/**
 * Turn-by-turn Kisan conversation, used when Gemini Live is not available:
 *   listen -> answer -> speak -> listen again.
 * The engine decides where each step runs (see src/voice/turnEngines.ts):
 *   - cloudTurnEngine: server fallback chain (OpenRouter, NVIDIA, Cloudflare...) while online;
 *   - phoneTurnEngine: the phone's own AI model and voice, with no internet.
 */
import type { LanguageCode } from '../types';
import type { TurnVoiceEngine } from '../voice/turnEngines';
import type { OfflineChatTurn } from './handlers';

export type TurnVoiceState = 'listening' | 'processing' | 'speaking';

export interface TurnVoiceCallbacks {
  onState: (state: TurnVoiceState) => void;
  onStatus: (text: string) => void;
  addMessage: (role: 'user' | 'assistant', text: string, language: LanguageCode) => number;
  updateMessage: (id: number, text: string) => void;
  onLanguage: (language: LanguageCode) => void;
  /** The conversation ended by itself (goodbye, silence, error). */
  onEnd: (error?: string) => void;
  isStopPhrase: (text: string) => boolean;
  /** Carries out a clear app command ("dashboard ki vellu") and returns what to say, or null. */
  runCommand?: (text: string) => Promise<string | null>;
}

const detectLanguage = (text: string, fallback: LanguageCode): LanguageCode => {
  if (/[\u0C00-\u0C7F]/u.test(text)) return 'te';
  if (/[\u0900-\u097F]/u.test(text)) return 'hi';
  if (/[a-z]{3,}/i.test(text)) return fallback === 'te' || fallback === 'hi' ? fallback : 'en';
  return fallback;
};

const LISTENING: Record<LanguageCode, string> = {
  te: 'చెప్పండి రైతు గారు, నేను వింటున్నాను.',
  hi: 'बोलिए किसान जी, मैं सुन रहा हूँ।',
  en: 'Yes farmer, I am listening.',
};

const GOODBYE: Record<LanguageCode, string> = {
  te: 'సరే రైతు గారు, మళ్ళీ కలుద్దాం.',
  hi: 'ठीक है किसान जी, फिर मिलेंगे।',
  en: 'Okay farmer, talk to you soon.',
};

const SORRY: Record<LanguageCode, string> = {
  te: 'క్షమించండి, ఇప్పుడు సమాధానం ఇవ్వలేకపోయాను. దయచేసి మళ్ళీ అడగండి.',
  hi: 'माफ़ कीजिए, अभी जवाब नहीं दे पाया। कृपया फिर से पूछें।',
  en: 'Sorry, I could not answer right now. Please ask again.',
};

/** Said when Kisan is called with no internet but the phone AI can answer. */
export const OFFLINE_NOTICE: Record<LanguageCode, string> = {
  te: 'రైతు గారు, ఇంటర్నెట్ లేదు. వేగంగా సమాధానం కావాలంటే మొబైల్ డేటా ఆన్ చేయండి. లేకపోతే ఫోన్‌లోని AI తో నెమ్మదిగా చెబుతాను. మీ ప్రశ్న చెప్పండి.',
  hi: 'किसान जी, इंटरनेट नहीं है। जल्दी जवाब के लिए मोबाइल डेटा चालू करें। नहीं तो फ़ोन के AI से धीरे-धीरे बताऊँगा। अपना सवाल बोलिए।',
  en: 'Farmer, there is no internet. Turn on mobile data for fast answers. Otherwise I will answer slowly using the phone. Please tell me your question.',
};

/** Said when there is no internet and the phone AI is not downloaded. */
export const NO_INTERNET: Record<LanguageCode, string> = {
  te: 'రైతు గారు, ఇంటర్నెట్ లేదు. దయచేసి మొబైల్ డేటా లేదా వైఫై ఆన్ చేసి మళ్ళీ “హే కిసాన్” అని పిలవండి.',
  hi: 'किसान जी, इंटरनेट नहीं है। कृपया मोबाइल डेटा या वाई-फ़ाई चालू करके फिर से “हे किसान” बोलिए।',
  en: 'Farmer, there is no internet. Please turn on mobile data or Wi-Fi and say “Hey Kisan” again.',
};

const NO_SPEECH_LIMIT = 2;

export class TurnVoiceSession {
  private stopped = false;
  private run = 0;
  private misses = 0;
  private failures = 0;
  private history: OfflineChatTurn[];

  constructor(
    private language: LanguageCode,
    private engine: TurnVoiceEngine,
    private callbacks: TurnVoiceCallbacks,
    history: OfflineChatTurn[] = []
  ) {
    this.history = history.slice(-8);
  }

  /** Start: answer the pending question, or say "I am listening" and listen. */
  start(firstQuestion: string | null, options: { greet?: boolean; greeting?: string } = {}): void {
    this.callbacks.onStatus(this.engine.label);
    const begin = () => {
      if (firstQuestion) void this.handleUserText(firstQuestion, { alreadyShown: false });
      else if (options.greet === false || options.greeting) void this.listen();
      else this.speak(LISTENING[this.language], () => this.listen());
    };
    if (options.greeting) {
      this.callbacks.addMessage('assistant', options.greeting, this.language);
      this.speak(options.greeting, begin);
    } else begin();
  }

  /** Re-ask a question the farmer already said (it is already on screen). */
  retry(question: string): void {
    void this.handleUserText(question, { alreadyShown: true });
  }

  /** A typed question during the conversation. */
  sendText(text: string): void {
    if (this.stopped) return;
    this.interrupt();
    void this.handleUserText(text, { alreadyShown: false });
  }

  /** Ended from outside (End button, page teardown): no onEnd callback. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.interrupt();
  }

  private interrupt() {
    this.run += 1;
    this.engine.stopAll();
  }

  private finish(error?: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.interrupt();
    this.callbacks.onEnd(error);
  }

  private speak(text: string, then?: () => void) {
    const run = this.run;
    this.callbacks.onState('speaking');
    this.engine.speak(text, this.language, () => {
      if (!this.stopped && run === this.run) then?.();
    });
  }

  private async listen() {
    if (this.stopped) return;
    const run = this.run;
    this.callbacks.onState('listening');
    const heard = await this.engine.listen(this.language);
    if (this.stopped || run !== this.run) return;
    if (!heard) {
      this.misses += 1;
      if (this.misses >= NO_SPEECH_LIMIT) this.finish();
      else void this.listen();
      return;
    }
    this.misses = 0;
    void this.handleUserText(heard, { alreadyShown: false });
  }

  private async handleUserText(text: string, { alreadyShown }: { alreadyShown: boolean }) {
    const clean = text.trim();
    if (!clean || this.stopped) return;
    const run = this.run;

    // Kisan answers in the language the farmer chose for the app, whatever words they mix in.
    const language = this.language;
    if (!alreadyShown) this.callbacks.addMessage('user', clean, language);

    if (this.callbacks.isStopPhrase(clean)) {
      this.callbacks.addMessage('assistant', GOODBYE[language], language);
      this.speak(GOODBYE[language], () => this.finish());
      return;
    }

    // App commands are done straight away, without asking the AI.
    if (this.callbacks.runCommand) {
      this.callbacks.onState('processing');
      let reply: string | null = null;
      try {
        reply = await this.callbacks.runCommand(clean);
      } catch {
        reply = null;
      }
      if (this.stopped || run !== this.run) return;
      if (reply) {
        this.callbacks.addMessage('assistant', reply, language);
        this.history.push({ role: 'user', text: clean }, { role: 'assistant', text: reply });
        this.history = this.history.slice(-8);
        this.speak(reply, () => this.listen());
        return;
      }
    }

    this.callbacks.onState('processing');
    this.callbacks.onStatus(`${this.engine.label} · thinking…`);
    const replyId = this.callbacks.addMessage('assistant', '…', language);
    try {
      const answer = await this.engine.ask(clean, language, this.history, (soFar) => {
        if (run === this.run) this.callbacks.updateMessage(replyId, soFar);
      });
      if (this.stopped || run !== this.run) return;
      this.failures = 0;
      this.callbacks.updateMessage(replyId, answer);
      this.callbacks.onStatus(this.engine.label);
      this.history.push({ role: 'user', text: clean }, { role: 'assistant', text: answer });
      this.history = this.history.slice(-8);
      this.speak(answer, () => this.listen());
    } catch {
      if (this.stopped || run !== this.run) return;
      this.failures += 1;
      // Say sorry and keep listening; give up only after repeated failures.
      this.callbacks.updateMessage(replyId, SORRY[language]);
      if (this.failures >= 3) this.speak(SORRY[language], () => this.finish());
      else this.speak(SORRY[language], () => this.listen());
    }
  }
}
