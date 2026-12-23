package com.urbankisan.app

import android.app.ActivityManager
import android.content.Context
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
        modelThread.execute {
            try {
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
                            audioBackend = null, // speech is recognised by Android itself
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
