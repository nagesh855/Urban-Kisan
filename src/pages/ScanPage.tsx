import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  FlaskConical,
  Leaf,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Square,
  Upload,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { BackButton } from '../components/BackButton';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { FertilizerSuggestion, PlantScanResult, ScanHistoryItem } from '../types';
import { FertilizerCards } from '../components/FertilizerCards';
import { compressImageToDataUrl, speakText, stopSpeaking } from '../utils/mediaAndSpeech';
import { registerCameraController, type VoiceScanOutcome } from '../voice/cameraBridge';

// Live-camera labels (the voice assistant can also press these by name).
const LIVE_CAMERA_TEXT = {
  open: { te: 'లైవ్ కెమెరా', hi: 'लाइव कैमरा', en: 'Live camera' },
  capture: { te: 'ఫోటో తీయండి', hi: 'फोटो लें', en: 'Take photo' },
  close: { te: 'కెమెరా మూసివేయండి', hi: 'कैमरा बंद करें', en: 'Close camera' },
} as const;

export function ScanPage() {
  const { language, t } = useLanguage();
  const { authFetch } = useAuth();

  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [activeResult, setActiveResult] = useState<PlantScanResult | null>(null);
  const [fertilizers, setFertilizers] = useState<FertilizerSuggestion[]>([]);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const label = (key: keyof typeof LIVE_CAMERA_TEXT) => LIVE_CAMERA_TEXT[key][language] || LIVE_CAMERA_TEXT[key].en;

  const loadHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/farmer/scans');
      if (res.ok) {
        const json = (await res.json()) as { scans?: ScanHistoryItem[] };
        if (Array.isArray(json.scans)) {
          setHistory(json.scans);
        }
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadHistory();
    return () => {
      stopSpeaking();
    };
  }, [loadHistory]);

  const runScan = async (imageDataUrl: string): Promise<{ result?: PlantScanResult; error?: string }> => {
    setAnalyzing(true);
    setError('');
    setActiveResult(null);
    stopSpeaking();
    setIsSpeaking(false);

    try {
      const res = await authFetch('/api/farmer/ai/scan', {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl, language }),
      });
      const json = (await res.json()) as {
        result?: PlantScanResult;
        savedRecord?: ScanHistoryItem | null;
        fertilizers?: FertilizerSuggestion[];
        error?: string;
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error || t('errorGeneric'));
      }
      setActiveResult(json.result);
      setFertilizers(json.fertilizers || []);
      if (json.savedRecord) {
        setHistory((prev) => [json.savedRecord!, ...prev.filter((item) => item.id !== json.savedRecord!.id)]);
      }
      return { result: json.result };
    } catch (err) {
      const message = err instanceof Error ? err.message : t('errorGeneric');
      setError(message);
      return { error: message };
    } finally {
      setAnalyzing(false);
    }
  };

  // ---- Live camera (used by touch and by the Kisan voice assistant) ----
  const closeCamera = useCallback(() => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const openCamera = useCallback(async () => {
    if (cameraStreamRef.current) {
      const started = Date.now();
      while (Date.now() - started < 3000) {
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0) return;
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      return;
    }
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOn(true);

      const started = Date.now();
      while (Date.now() - started < 5000) {
        const video = videoRef.current;
        if (video && video.srcObject !== stream) {
          video.srcObject = stream;
          void video.play().catch(() => undefined);
        }
        if (video && video.readyState >= 2 && video.videoWidth > 0) return;
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      throw new Error('The camera opened but the live preview did not start.');
    } catch (err) {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      setCameraOn(false);
      const message = err instanceof Error && /NotAllowed|Permission/i.test(err.name + err.message)
        ? 'Camera permission was denied. Allow camera access for this site.'
        : err instanceof Error && err.message
          ? err.message
          : 'Could not open the camera.';
      setCameraError(message);
      throw new Error(message);
    }
  }, []);

  // Attach the stream once the <video> element is on screen.
  useEffect(() => {
    const video = videoRef.current;
    if (cameraOn && video && cameraStreamRef.current && video.srcObject !== cameraStreamRef.current) {
      video.srcObject = cameraStreamRef.current;
      void video.play().catch(() => undefined);
    }
  }, [cameraOn]);

  /** Grab a frame from the live camera as a JPEG data URL. */
  const grabFrame = async (): Promise<string> => {
    const started = Date.now();
    while (Date.now() - started < 6000) {
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        // Give auto-exposure a moment after the camera starts.
        if (Date.now() - started < 600) await new Promise((resolve) => setTimeout(resolve, 600));
        const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.85);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The camera did not show a picture.');
  };

  const captureAndScan = async (): Promise<VoiceScanOutcome> => {
    try {
      if (!cameraStreamRef.current) {
        await openCamera();
      } else {
        const started = Date.now();
        while (Date.now() - started < 3000) {
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0) break;
          await new Promise((resolve) => window.setTimeout(resolve, 100));
        }
      }
      const dataUrl = await grabFrame();
      closeCamera();
      setPreviewUrl(dataUrl);
      const { result, error: scanError } = await runScan(dataUrl);
      if (!result) return { ok: false, error: scanError || 'The plant could not be analyzed.' };
      return {
        ok: true,
        isPlantClear: result.isPlantClear,
        crop: result.crop,
        problem: result.problem,
        cause: result.cause,
        severity: result.severity,
        organicTreatment: result.organic_treatment,
        chemicalTreatment: result.chemical_treatment.map((med) => `${med.name}: ${med.usage} (${med.precautions})`),
        prevention: result.prevention,
        clarification: result.isPlantClear ? undefined : result.clarificationMessage,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not take the photo.' };
    }
  };

  // Let the voice assistant drive the camera while this page is open.
  const captureRef = useRef(captureAndScan);
  captureRef.current = captureAndScan;
  useEffect(() => {
    const unregister = registerCameraController({
      open: openCamera,
      capture: () => captureRef.current(),
      close: closeCamera,
      isOpen: () => cameraStreamRef.current !== null,
    });
    return () => {
      unregister();
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    };
  }, [openCamera, closeCamera]);

  const handleFileChange = async (file?: File) => {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageToDataUrl(file);
      setPreviewUrl(compressed);
      await runScan(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    }
  };

  const handleListenToggle = () => {
    if (!activeResult || !activeResult.isPlantClear) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const organicText = activeResult.organic_treatment.join('. ');
    const medsText =
      activeResult.chemical_treatment.length > 0
        ? activeResult.chemical_treatment
            .map((m) => `${m.name}. ${m.usage}. ${m.precautions}`)
            .join('. ')
        : t('scanNoMedicines');
    const prevText = activeResult.prevention.join('. ');

    const speechBody = [
      `${t('scanResultCrop')}: ${activeResult.crop}.`,
      `${t('scanSectionWrong')}: ${activeResult.problem}.`,
      `${t('scanSectionWhy')}: ${activeResult.cause}.`,
      `${t('scanSectionOrganic')}: ${organicText}.`,
      `${t('scanSectionMedicines')}: ${medsText}.`,
      `${t('scanSectionPrevention')}: ${prevText}.`,
      activeResult.severity === 'high' || activeResult.chemical_treatment.length > 0
        ? t('scanSevereOfficerNote')
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    const started = speakText(speechBody, language, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
    if (!started) {
      setIsSpeaking(false);
    }
  };

  const handleSelectHistory = (item: ScanHistoryItem) => {
    stopSpeaking();
    setIsSpeaking(false);
    setError('');
    setPreviewUrl(item.imageDataUrl);
    setActiveResult(item.result);
    setFertilizers([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(
        language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-IN',
        { day: 'numeric', month: 'short', year: 'numeric' }
      );
    } catch {
      return iso.slice(0, 10);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <BackButton />
        <h1 className="text-2xl sm:text-3xl font-bold text-[#2b1d14]">{t('scanPageTitle')}</h1>
        <p className="text-base text-[#6b5444] mt-1">{t('scanPageSubtitle')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Upload / Camera & Preview Card */}
        <section className="lg:col-span-5 bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-5">
          {cameraOn ? (
            <div className="space-y-4">
              <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-black border border-emerald-950/10">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void captureAndScan()}
                  className="min-h-[52px] px-4 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold flex items-center justify-center gap-2"
                >
                  <Camera className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{label('capture')}</span>
                </button>
                <button
                  type="button"
                  onClick={closeCamera}
                  className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-[#2b1d14] text-base font-bold flex items-center justify-center gap-2"
                >
                  <X className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{label('close')}</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void openCamera().catch(() => undefined)}
              className="w-full min-h-[52px] px-4 py-3 rounded-2xl border-2 border-green-700 text-green-800 hover:bg-[#f3ece3] text-base font-bold flex items-center justify-center gap-2"
            >
              <Video className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>{label('open')}</span>
            </button>
          )}
          {cameraError && (
            <p role="alert" className="text-sm font-semibold text-amber-800">{cameraError}</p>
          )}
          {cameraOn ? null : previewUrl ? (
            <div className="space-y-4">
              <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#f3ece3] border border-emerald-950/10">
                <img
                  src={previewUrl}
                  alt={t('scanPageTitle')}
                  className="w-full h-full object-cover"
                />
                {analyzing && (
                  <div className="absolute inset-0 bg-[#1f140d]/70 flex flex-col items-center justify-center gap-3 text-white p-4 text-center">
                    <Loader2 className="w-10 h-10 animate-spin" aria-hidden="true" />
                    <span className="text-lg font-bold">{t('scanAnalyzing')}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void openCamera().catch(() => undefined)}
                  className="min-h-[52px] px-4 py-3 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Camera className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('scanCameraBtn')}</span>
                </button>

                <label className="min-h-[52px] px-4 py-3 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-[#2b1d14] text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors">
                  <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('scanSelectBtn')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void handleFileChange(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center text-center py-4">
              <div className="w-20 h-20 rounded-3xl bg-[#f3ece3] text-green-700 flex items-center justify-center mb-4">
                <Camera className="w-10 h-10" aria-hidden="true" />
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-[#2b1d14]">
                {t('scanBoxTitle')}
              </h2>
              <p className="text-base text-[#6b5444] mt-2 max-w-sm">{t('scanBoxHint')}</p>

              <div className="w-full mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void openCamera().catch(() => undefined)}
                  className="min-h-[56px] px-5 py-3.5 rounded-2xl bg-green-700 hover:bg-green-800 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Camera className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('scanCameraBtn')}</span>
                </button>

                <label className="min-h-[56px] px-5 py-3.5 rounded-2xl bg-[#f3ece3] hover:bg-[#e8dccb] text-[#2b1d14] text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors">
                  <Upload className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>{t('scanSelectBtn')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      void handleFileChange(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          <ul className="space-y-2 text-sm sm:text-base text-[#6b5444] border-t border-emerald-950/10 pt-4 list-disc pl-5">
            <li>{t('scanTip1')}</li>
            <li>{t('scanTip2')}</li>
          </ul>
        </section>

        {/* Result Panel */}
        <section className="lg:col-span-7 space-y-5">
          {error && (
            <div
              role="alert"
              className="bg-amber-50 border border-amber-300 rounded-3xl p-5 space-y-3 text-amber-950"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-base font-semibold">{error}</p>
              </div>
              {previewUrl && !analyzing && (
                <button
                  type="button"
                  onClick={() => void runScan(previewUrl)}
                  className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-amber-800 hover:bg-amber-900 text-white font-bold text-base"
                >
                  {t('retryBtn')}
                </button>
              )}
            </div>
          )}

          {activeResult && !activeResult.isPlantClear && (
            <div className="bg-amber-50 border border-amber-300 rounded-3xl p-6 space-y-3">
              <div className="flex items-center gap-3 text-amber-900">
                <AlertTriangle className="w-7 h-7 shrink-0" aria-hidden="true" />
                <h2 className="text-xl font-bold">{t('scanClearNoteTitle')}</h2>
              </div>
              <p className="text-base text-amber-950 leading-relaxed">
                {activeResult.clarificationMessage || t('scanClearNoteFallback')}
              </p>
            </div>
          )}

          {activeResult && activeResult.isPlantClear && (
            <div className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6 space-y-6">
              {/* Header + Listen Button */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-emerald-950/10">
                <div>
                  <div className="text-sm font-semibold text-[#6b5444]">
                    {t('scanResultCrop')}: <span className="text-[#2b1d14] font-bold">{activeResult.crop}</span>
                    {' · '}
                    {t('scanResultSeverity')}:{' '}
                    <span
                      className={`font-bold inline-flex items-center gap-1 ${
                        activeResult.severity === 'high'
                          ? 'text-red-700'
                          : activeResult.severity === 'medium'
                            ? 'text-amber-700'
                            : 'text-leaf-700'
                      }`}
                    >
                      {activeResult.severity === 'high' ? (
                        <AlertTriangle className="w-4 h-4 inline" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 inline" aria-hidden="true" />
                      )}
                      {activeResult.severity === 'high'
                        ? t('severityHigh')
                        : activeResult.severity === 'medium'
                          ? t('severityMedium')
                          : t('severityLow')}
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold text-[#2b1d14] mt-1">
                    {activeResult.problem}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={handleListenToggle}
                  className={`min-h-[52px] px-5 py-3 rounded-2xl text-base font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors ${
                    isSpeaking
                      ? 'bg-amber-700 hover:bg-amber-800 text-white'
                      : 'bg-green-700 hover:bg-green-800 text-white'
                  }`}
                >
                  {isSpeaking ? (
                    <>
                      <Square className="w-5 h-5" aria-hidden="true" />
                      <span>{t('scanStopListenBtn')}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-5 h-5" aria-hidden="true" />
                      <span>{t('scanListenBtn')}</span>
                    </>
                  )}
                </button>
              </div>

              {/* 1. What is wrong */}
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-[#2b1d14]">{t('scanSectionWrong')}</h3>
                <p className="text-base text-[#4a3426] leading-relaxed">{activeResult.problem}</p>
              </div>

              {/* 2. Why it happened */}
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-[#2b1d14]">{t('scanSectionWhy')}</h3>
                <p className="text-base text-[#4a3426] leading-relaxed">{activeResult.cause}</p>
              </div>

              {/* 3. How to remove it (Organic First) */}
              <div className="space-y-2.5 bg-[#faf6f0] rounded-2xl p-4 sm:p-5 border border-emerald-950/10">
                <div className="flex items-center gap-2 text-green-800">
                  <Leaf className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold">{t('scanSectionOrganic')}</h3>
                </div>
                <ul className="space-y-2 text-base text-[#2b1d14] list-disc pl-5">
                  {activeResult.organic_treatment.map((step, index) => (
                    <li key={index}>{step}</li>
                  ))}
                </ul>
              </div>

              {/* 4. Medicines */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-[#2b1d14]">
                  <FlaskConical className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold">{t('scanSectionMedicines')}</h3>
                </div>
                {activeResult.chemical_treatment.length === 0 ? (
                  <p className="text-base text-[#6b5444]">{t('scanNoMedicines')}</p>
                ) : (
                  <div className="space-y-3">
                    {activeResult.chemical_treatment.map((med, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-2xl bg-[#faf6f0] border border-emerald-950/10 space-y-1.5"
                      >
                        <div className="text-base font-bold text-[#2b1d14]">{med.name}</div>
                        <p className="text-sm sm:text-base text-[#4a3426]">
                          <span className="font-semibold">{t('scanMedicineUsage')}:</span>{' '}
                          {med.usage}
                        </p>
                        <p className="text-sm sm:text-base text-amber-900">
                          <span className="font-semibold">{t('scanMedicinePrecautions')}:</span>{' '}
                          {med.precautions}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Mandatory Officer Confirmation Note */}
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-sm sm:text-base font-semibold">
                    {t('scanSevereOfficerNote')}
                  </p>
                </div>
              </div>

              {/* 5. Prevention */}
              <div className="space-y-2 pt-2 border-t border-emerald-950/10">
                <div className="flex items-center gap-2 text-[#2b1d14]">
                  <ShieldCheck className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
                  <h3 className="text-lg font-bold">{t('scanSectionPrevention')}</h3>
                </div>
                <ul className="space-y-2 text-base text-[#4a3426] list-disc pl-5">
                  {activeResult.prevention.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeResult && activeResult.isPlantClear && <FertilizerCards suggestions={fertilizers} />}

          {/* Scan History */}
          <section className="bg-white rounded-3xl border border-emerald-950/10 p-5 sm:p-6">
            <div className="flex items-center gap-2.5 mb-4">
              <Clock className="w-5 h-5 text-green-700 shrink-0" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[#2b1d14]">{t('scanHistoryTitle')}</h2>
            </div>

            {loadingHistory ? (
              <p className="text-base text-[#6b5444]">{t('loadingData')}</p>
            ) : history.length === 0 ? (
              <p className="text-base text-[#6b5444]">{t('scanHistoryEmpty')}</p>
            ) : (
              <div className="divide-y divide-emerald-950/10">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectHistory(item)}
                    className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center gap-4 text-left hover:bg-[#faf6f0] rounded-xl px-2 -mx-2 transition-colors"
                  >
                    <img
                      src={item.imageDataUrl}
                      alt={item.result.crop}
                      className="w-16 h-16 rounded-2xl object-cover shrink-0 bg-[#f3ece3]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#6b5444]">
                        {formatDate(item.createdAt)} · {item.result.crop}
                      </div>
                      <div className="text-base font-bold text-[#2b1d14] truncate mt-0.5">
                        {item.result.problem}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </section>
      </div>
    </div>
  );
}
