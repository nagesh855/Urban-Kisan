package com.urbankisan.app

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import android.util.Log
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Runs the farming AI model on the phone itself (Google LiteRT-LM + Gemma), so Kisan,
 * plant scan and the advice pages keep working with no internet.
 *
 * The model file lives in the app's external files folder:
 *   /sdcard/Android/data/com.urbankisan.app/files/models/<name>.litertlm
 * It is downloaded once from Hugging Face (download()), or copied there over USB with
 *   adb push gemma-4-E2B-it.litertlm /sdcard/Android/data/com.urbankisan.app/files/models/
 */
@CapacitorPlugin(name = "OfflineAi")
class OfflineAiPlugin : Plugin() {

    companion object {
        private const val TAG = "OfflineAi"
        const val DEFAULT_MODEL = "gemma-4-E2B-it.litertlm"
        const val DEFAULT_URL =
            "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm"
    }

    /** One thread for the model (it is not thread-safe), one for downloads. */
    private val modelThread = Executors.newSingleThreadExecutor()
    private val downloadThread = Executors.newSingleThreadExecutor()

    @Volatile private var engine: Engine? = null
    @Volatile private var loadedPath: String? = null
    @Volatile private var backendName: String = ""
    @Volatile private var loading = false
    @Volatile private var lastError: String = ""
    @Volatile private var activeConversation: Conversation? = null
    private val downloading = AtomicBoolean(false)
    private val cancelDownload = AtomicBoolean(false)

    private fun modelsDir(): File {
        val base = context.getExternalFilesDir(null) ?: context.filesDir
        return File(base, "models").apply { mkdirs() }
    }

    private fun modelFile(name: String?): File = File(modelsDir(), (name ?: DEFAULT_MODEL).substringAfterLast('/'))

    private fun totalRamMb(): Long {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val info = ActivityManager.MemoryInfo()
        am.getMemoryInfo(info)
        return info.totalMem / (1024 * 1024)
    }

    // ------------------------------------------------------------------ status

    @PluginMethod
    fun status(call: PluginCall) {
        val file = modelFile(call.getString("model"))
        val partial = File(file.path + ".part")
        call.resolve(JSObject().apply {
            put("modelPath", file.absolutePath)
            put("modelPresent", file.exists() && file.length() > 100L * 1024 * 1024)
            put("modelBytes", if (file.exists()) file.length() else 0L)
            put("partialBytes", if (partial.exists()) partial.length() else 0L)
            put("downloading", downloading.get())
            put("loaded", engine != null)
            put("loading", loading)
            put("backend", backendName)
            put("error", lastError)
            put("deviceRamMb", totalRamMb())
        })
    }

    // ---------------------------------------------------------------- download

    @PluginMethod
    fun download(call: PluginCall) {
        if (!downloading.compareAndSet(false, true)) {
            call.reject("A model download is already running.")
            return
        }
        cancelDownload.set(false)
        val url = call.getString("url") ?: DEFAULT_URL
        val target = modelFile(call.getString("model"))
        call.resolve(JSObject().put("started", true))

        downloadThread.execute {
            val partial = File(target.path + ".part")
            try {
                var done = if (partial.exists()) partial.length() else 0L
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = true
                    connectTimeout = 20_000
                    readTimeout = 60_000
                    if (done > 0) setRequestProperty("Range", "bytes=$done-")
                }
                val code = conn.responseCode
                if (code != 200 && code != 206) throw IllegalStateException("Download failed (HTTP $code).")
                if (code == 200) done = 0L // server ignored the resume request: start over
                val total = done + conn.contentLengthLong.coerceAtLeast(0L)
                var lastSent = 0L
                conn.inputStream.use { input ->
                    FileOutputStream(partial, code == 206).use { out ->
                        val buffer = ByteArray(1 shl 16)
                        while (true) {
                            if (cancelDownload.get()) throw InterruptedException("Download paused.")
                            val read = input.read(buffer)
                            if (read < 0) break
                            out.write(buffer, 0, read)
                            done += read
                            if (done - lastSent > 4L * 1024 * 1024) {
                                lastSent = done
                                notifyListeners("downloadProgress", JSObject().apply {
                                    put("bytes", done); put("total", total); put("done", false)
                                })
                            }
                        }
                    }
                }
                if (total > 0 && done < total) throw IllegalStateException("Download was cut off. Tap download again to resume.")
                if (target.exists()) target.delete()
                if (!partial.renameTo(target)) throw IllegalStateException("Could not save the model file.")
                notifyListeners("downloadProgress", JSObject().apply {
                    put("bytes", done); put("total", done); put("done", true)
                })
            } catch (e: Throwable) {
                Log.w(TAG, "download failed", e)
                notifyListeners("downloadProgress", JSObject().apply {
                    put("bytes", if (partial.exists()) partial.length() else 0L)
                    put("done", false)
                    put("error", e.message ?: "Download failed.")
                })
            } finally {
                downloading.set(false)
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        cancelDownload.set(true)
        call.resolve()
    }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        modelThread.execute {
            closeEngine()
            val file = modelFile(call.getString("model"))
            file.delete()
            File(file.path + ".part").delete()
            call.resolve()
        }
    }

    // ------------------------------------------------------------------- load

    @PluginMethod
    fun load(call: PluginCall) {
        val file = modelFile(call.getString("model"))
        val preferGpu = call.getBoolean("gpu", true) ?: true
        // An explicit choice (e.g. from the settings screen) reloads on that backend.
        val forceBackend = if (call.data.has("gpu")) (if (preferGpu) "gpu" else "cpu") else null
        modelThread.execute {
            try {
                if (forceBackend != null && engine != null && backendName != forceBackend) closeEngine()
                ensureEngine(file, preferGpu)
                call.resolve(JSObject().apply { put("loaded", true); put("backend", backendName) })
            } catch (e: Throwable) {
                call.reject(e.message ?: "Could not load the offline model.")
            }
        }
    }

    /** Runs on modelThread. Tries the GPU first (much faster), then falls back to the CPU. */
    private fun ensureEngine(file: File, preferGpu: Boolean): Engine {
        engine?.let { if (loadedPath == file.absolutePath) return it }
        closeEngine()
        if (!file.exists()) throw IllegalStateException("The offline AI model is not downloaded yet.")
        loading = true
        lastError = ""
        try {
            val attempts = if (preferGpu) listOf("gpu", "cpu") else listOf("cpu")
            var failure: Throwable? = null
            for (name in attempts) {
                try {
                    val backend: Backend = if (name == "gpu") Backend.GPU() else Backend.CPU()
                    val created = Engine(
                        EngineConfig(
                            modelPath = file.absolutePath,
                            backend = backend,
                            visionBackend = backend, // plant photos
                            audioBackend = Backend.CPU(), // offline speech-to-text (Telugu too)
                            maxNumTokens = 4096,
                            maxNumImages = 1,
                            cacheDir = context.cacheDir.absolutePath,
                        )
                    )
                    created.initialize()
                    engine = created
                    loadedPath = file.absolutePath
                    backendName = name
                    Log.i(TAG, "model loaded on $name")
                    return created
                } catch (e: Throwable) {
                    Log.w(TAG, "load on $name failed", e)
                    failure = e
                }
            }
            throw IllegalStateException("Could not start the offline AI: ${failure?.message}", failure)
        } catch (e: Throwable) {
            lastError = e.message ?: "load failed"
            throw e
        } finally {
            loading = false
        }
    }

    private fun closeEngine() {
        try { activeConversation?.close() } catch (_: Throwable) {}
        activeConversation = null
        try { engine?.close() } catch (_: Throwable) {}
        engine = null
        loadedPath = null
        backendName = ""
    }

    // --------------------------------------------------------------- generate

    /**
     * generate({ requestId, system, prompt, history?, imageBase64?, temperature?, maxTokens? })
     * Streams partial text as "token" events ({ requestId, text }) and resolves with the full text.
     * Each call is a fresh conversation, so answers never leak between pages.
     */
    @PluginMethod
    fun generate(call: PluginCall) {
        val requestId = call.getString("requestId") ?: ""
        val system = call.getString("system") ?: ""
        val prompt = call.getString("prompt") ?: ""
        val imageBase64 = call.getString("imageBase64")
        val temperature = call.getDouble("temperature") ?: 0.4
        val maxTokens = call.getInt("maxTokens") ?: 1024
        val history = call.getArray("history")
        val file = modelFile(call.getString("model"))

        call.setKeepAlive(true)
        modelThread.execute {
            var conversation: Conversation? = null
            try {
                val eng = ensureEngine(file, true)
                val initial = mutableListOf<Message>()
                if (history != null) {
                    for (i in 0 until history.length()) {
                        val item = history.getJSONObject(i)
                        val text = item.optString("text")
                        if (text.isBlank()) continue
                        initial += if (item.optString("role") == "assistant") Message.model(text) else Message.user(text)
                    }
                }
                conversation = eng.createConversation(
                    ConversationConfig(
                        systemInstruction = Contents.of(system.ifBlank { "You are UrbanKisan AI, a farming assistant." }),
                        initialMessages = initial,
                        samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = temperature, seed = 0),
                        maxOutputToken = maxTokens,
                    )
                )
                activeConversation = conversation

                val parts = mutableListOf<Content>()
                var imageFile: File? = null
                if (!imageBase64.isNullOrBlank()) {
                    val clean = imageBase64.substringAfter("base64,")
                    imageFile = File.createTempFile("scan", ".jpg", context.cacheDir).apply {
                        writeBytes(Base64.decode(clean, Base64.DEFAULT))
                    }
                    parts += Content.ImageFile(imageFile.absolutePath)
                }
                parts += Content.Text(prompt)

                val full = StringBuilder()
                val finished = java.util.concurrent.CountDownLatch(1)
                var streamError: Throwable? = null
                conversation.sendMessageAsync(
                    Contents.of(parts),
                    object : MessageCallback {
                        override fun onMessage(message: Message) {
                            val piece = textOf(message)
                            if (piece.isEmpty()) return
                            full.append(piece)
                            notifyListeners("token", JSObject().apply {
                                put("requestId", requestId); put("text", piece)
                            })
                        }
                        override fun onDone() { finished.countDown() }
                        override fun onError(throwable: Throwable) {
                            streamError = throwable
                            finished.countDown()
                        }
                    },
                )
                finished.await()
                imageFile?.delete()
                streamError?.let { throw it }
                call.resolve(JSObject().apply { put("text", full.toString()); put("backend", backendName) })
            } catch (e: Throwable) {
                Log.w(TAG, "generate failed", e)
                call.reject(e.message ?: "The offline AI could not answer.")
            } finally {
                try { conversation?.close() } catch (_: Throwable) {}
                if (activeConversation === conversation) activeConversation = null
                call.setKeepAlive(false)
            }
        }
    }

    // ----------------------------------------------------------- offline listening

    private val recordThread = Executors.newSingleThreadExecutor()
    private val stopRecording = AtomicBoolean(false)
    private val SAMPLE_RATE = 16000

    /**
     * listen({ language: "te"|"hi"|"en", maxMs?, silenceMs? })
     * Records one utterance from the microphone (stops by itself after a pause) and has the
     * on-phone model write down what was said. Works with no internet and in Telugu, which
     * Android's own offline recognizer does not support. Emits "listenState" events
     * ({ state: "listening" | "transcribing" }) and resolves with { text } ("" if silent).
     */
    @PluginMethod
    fun listen(call: PluginCall) {
        val language = call.getString("language") ?: "en"
        val maxMs = call.getInt("maxMs") ?: 15000
        val silenceMs = call.getInt("silenceMs") ?: 1200
        val file = modelFile(call.getString("model"))
        stopRecording.set(false)
        recordThread.execute {
            try {
                val pcm = recordUtterance(maxMs, silenceMs)
                if (pcm == null) {
                    call.resolve(JSObject().apply { put("text", "") })
                    return@execute
                }
                notifyListeners("listenState", JSObject().apply { put("state", "transcribing") })
                modelThread.execute {
                    var conversation: Conversation? = null
                    try {
                        val eng = ensureEngine(file, true)
                        val languageName = when (language) { "te" -> "Telugu (write in Telugu script)"; "hi" -> "Hindi (write in Devanagari script)"; else -> "English" }
                        conversation = eng.createConversation(
                            ConversationConfig(
                                systemInstruction = Contents.of("You write down exactly what a farmer says. Output only the spoken words."),
                                samplerConfig = SamplerConfig(topK = 1, topP = 1.0, temperature = 0.0, seed = 0),
                                maxOutputToken = 160,
                            )
                        )
                        activeConversation = conversation
                        val prompt = "Transcribe this audio. The farmer most likely speaks $languageName. Write only the words they said, nothing else. If there is no clear human speech, write exactly NONE."
                        val reply = conversation.sendMessage(Contents.of(listOf(Content.AudioBytes(toWav(pcm)), Content.Text(prompt))))
                        var text = textOf(reply).trim().trim('"').trim()
                        if (text.equals("NONE", ignoreCase = true) || text.trimEnd('.').equals("none", ignoreCase = true)) text = ""
                        Log.i(TAG, "heard ($language): $text")
                        call.resolve(JSObject().apply { put("text", text) })
                    } catch (e: Throwable) {
                        Log.w(TAG, "transcribe failed", e)
                        call.reject(e.message ?: "Could not understand the recording.")
                    } finally {
                        try { conversation?.close() } catch (_: Throwable) {}
                        if (activeConversation === conversation) activeConversation = null
                    }
                }
            } catch (e: SecurityException) {
                call.reject("Microphone permission is needed.")
            } catch (e: Throwable) {
                Log.w(TAG, "listen failed", e)
                call.reject(e.message ?: "Could not use the microphone.")
            }
        }
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        stopRecording.set(true)
        call.resolve()
    }

    /** 16 kHz mono 16-bit PCM of one utterance, or null when nobody spoke. */
    @Suppress("MissingPermission")
    private fun recordUtterance(maxMs: Int, silenceMs: Int): ByteArray? {
        val minBuffer = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val recorder = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION, SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuffer, SAMPLE_RATE),
        )
        if (recorder.state != AudioRecord.STATE_INITIALIZED) throw IllegalStateException("Microphone is busy.")
        val out = ByteArrayOutputStream()
        val frame = ShortArray(SAMPLE_RATE / 20) // 50 ms
        val bytes = ByteArray(frame.size * 2)
        var noiseFloor = 0.0
        var frames = 0
        var spoke = false
        var speechFrames = 0
        var quietMs = 0
        var peak = 0.0
        val started = System.currentTimeMillis()
        notifyListeners("listenState", JSObject().apply { put("state", "listening") })
        try {
            recorder.startRecording()
            while (!stopRecording.get()) {
                val read = recorder.read(frame, 0, frame.size)
                if (read <= 0) continue
                var sum = 0.0
                for (i in 0 until read) {
                    sum += frame[i] * frame[i].toDouble()
                    bytes[i * 2] = (frame[i].toInt() and 0xff).toByte()
                    bytes[i * 2 + 1] = (frame[i].toInt() shr 8 and 0xff).toByte()
                }
                out.write(bytes, 0, read * 2)
                val rms = Math.sqrt(sum / read)
                if (rms > peak) peak = rms
                frames++
                if (frames <= 6) { noiseFloor = maxOf(noiseFloor, rms); continue } // first 300 ms: room noise
                // Real speech near the phone is far louder than room noise; the model invents
                // sentences from noise, so only clear, sustained speech counts (8 x 50 ms).
                val loud = rms > maxOf(650.0, noiseFloor * 3.0)
                if (loud) { speechFrames++; quietMs = 0; if (speechFrames >= 8) spoke = true }
                else if (spoke) quietMs += 50
                val elapsed = System.currentTimeMillis() - started
                if (spoke && quietMs >= silenceMs) break
                if (!spoke && elapsed > 7000) break
                if (elapsed > maxMs) break
            }
        } finally {
            try { recorder.stop() } catch (_: Throwable) {}
            recorder.release()
        }
        Log.i(TAG, "recorded ${out.size() / 32} ms, noise ${noiseFloor.toInt()}, peak ${peak.toInt()}, speech=$spoke")
        return if (spoke) out.toByteArray() else null
    }

    private fun toWav(pcm: ByteArray): ByteArray {
        val header = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        header.put("RIFF".toByteArray()); header.putInt(36 + pcm.size); header.put("WAVE".toByteArray())
        header.put("fmt ".toByteArray()); header.putInt(16); header.putShort(1); header.putShort(1)
        header.putInt(SAMPLE_RATE); header.putInt(SAMPLE_RATE * 2); header.putShort(2); header.putShort(16)
        header.put("data".toByteArray()); header.putInt(pcm.size)
        return header.array() + pcm
    }

    // ------------------------------------------------- offline "Hey Kisan" (Android 13+)

    private fun recognizerIntent(locale: String) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
    }

    /**
     * speechPackStatus({ locale }) -> { supported, installed, pending }
     * Whether Android's on-device recognizer can hear this language with no internet.
     */
    @PluginMethod
    fun speechPackStatus(call: PluginCall) {
        val locale = call.getString("locale") ?: "en-IN"
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
            call.resolve(JSObject().apply { put("supported", false); put("installed", false); put("pending", false) })
            return
        }
        activity.runOnUiThread {
            val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            recognizer.checkRecognitionSupport(recognizerIntent(locale), context.mainExecutor, object : RecognitionSupportCallback {
                override fun onSupportResult(support: RecognitionSupport) {
                    val wanted = locale.lowercase()
                    fun has(list: List<String>) = list.any { it.lowercase() == wanted }
                    call.resolve(JSObject().apply {
                        put("supported", has(support.supportedOnDeviceLanguages) || has(support.installedOnDeviceLanguages))
                        put("installed", has(support.installedOnDeviceLanguages))
                        put("pending", has(support.pendingOnDeviceLanguages))
                    })
                    recognizer.destroy()
                }
                override fun onError(error: Int) {
                    call.resolve(JSObject().apply { put("supported", false); put("installed", false); put("pending", false); put("error", error) })
                    recognizer.destroy()
                }
            })
        }
    }

    /** downloadSpeechPack({ locale }): asks Android to download the offline pack (needs internet once). */
    @PluginMethod
    fun downloadSpeechPack(call: PluginCall) {
        val locale = call.getString("locale") ?: "en-IN"
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
            call.resolve(JSObject().apply { put("started", false) })
            return
        }
        activity.runOnUiThread {
            try {
                val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                recognizer.triggerModelDownload(recognizerIntent(locale))
                Log.i(TAG, "offline speech pack download requested: $locale")
                call.resolve(JSObject().apply { put("started", true) })
                // Keep the connection open while the download is handed over.
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ recognizer.destroy() }, 20000)
            } catch (e: Throwable) {
                Log.w(TAG, "speech pack download failed", e)
                call.resolve(JSObject().apply { put("started", false); put("error", e.message ?: "") })
            }
        }
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        try { activeConversation?.cancelProcess() } catch (_: Throwable) {}
        call.resolve()
    }

    private fun textOf(message: Message): String =
        message.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }

    override fun handleOnDestroy() {
        modelThread.execute { closeEngine() }
        super.handleOnDestroy()
    }
}
