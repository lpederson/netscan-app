package com.netscan.vpn

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * The blocking policy in force, shared by the VPN service (which applies it)
 * and the React Native module (which replaces it when the user changes the
 * settings). The compiled settings and downloaded blocklists are saved in the
 * app's private files, so blocking keeps working when the app isn't open.
 */
object BlockStore {
  private const val TAG = "NetScanBlock"
  private const val CONFIG_FILE = "block-config.json"
  private const val LIST_DIR = "blocklists"
  /** Per list, so a huge list can't exhaust memory. */
  const val MAX_LIST_DOMAINS = 500_000
  private const val MAX_DOWNLOAD_BYTES = 40L * 1024 * 1024

  @Volatile
  var policy: BlockPolicy = BlockPolicy()
    private set

  /** Who paused blocking last: "notification" if it was the notification's button. */
  @Volatile
  var pausedBy: String? = null
    private set

  /** Goes up with every change of settings, so open connections can be checked again. */
  @Volatile
  var generation = 0
    private set

  private var config: JSONObject? = null
  private var dir: File? = null
  /** Blocklists already in memory, by id, so a settings change doesn't reread them. */
  private val loadedLists = HashMap<String, Set<String>>()

  @Synchronized
  fun init(context: Context) {
    if (dir != null) return
    dir = context.filesDir
    val file = File(context.filesDir, CONFIG_FILE)
    if (file.exists()) {
      try {
        val saved = JSONObject(file.readText())
        config = saved
        pausedBy = saved.optString("pausedBy").ifEmpty { null }
        policy = build(saved)
      } catch (e: Exception) {
        Log.w(TAG, "Could not read the saved blocking settings", e)
      }
    }
  }

  /** Applies and saves new settings (JSON from src/blocking/compile.ts). */
  @Synchronized
  fun apply(configJson: String) {
    val config = JSONObject(configJson)
    this.config = config
    pausedBy = config.optString("pausedBy").ifEmpty { null }
    policy = build(config)
    generation++
    dir?.let { File(it, CONFIG_FILE).writeText(configJson) }
  }

  /**
   * Pauses blocking until [until] (0: resumes it), from the notification.
   * The app adopts the change into its own settings when it next looks.
   */
  @Synchronized
  fun pauseFromNotification(until: Long) {
    val current = JSONObject((config ?: JSONObject()).toString())
    apply(current.put("pausedUntil", until).put("pausedBy", "notification").toString())
  }

  fun parseConfig(config: JSONObject, lists: Map<String, Set<String>>): BlockPolicy {
    val rules = mutableListOf<BlockPolicy.Rule>()
    val array = config.optJSONArray("rules") ?: JSONArray()
    for (i in 0 until array.length()) {
      val r = array.getJSONObject(i)
      val except = r.optJSONArray("except") ?: JSONArray()
      val exceptDomains = r.optJSONArray("exceptDomains") ?: JSONArray()
      rules +=
        BlockPolicy.Rule(
          pattern = r.getString("pattern").lowercase(),
          subdomains = r.optBoolean("subdomains", true),
          allow = r.optBoolean("allow", false),
          uid = if (r.isNull("uid")) null else r.getInt("uid"),
          exceptPackages = (0 until except.length()).map { except.getString(it) },
          priority = r.getInt("priority"),
          reason = r.optString("reason", "Blocked"),
          longName = r.optBoolean("longName", false),
          exceptDomains = (0 until exceptDomains.length()).map { exceptDomains.getString(it).lowercase() },
        )
    }
    return BlockPolicy(
      enabled = config.optBoolean("enabled", false),
      pausedUntil = config.optLong("pausedUntil", 0),
      nullAddress = config.optString("response") == "null",
      uncloak = config.optBoolean("uncloak", false),
      rules = rules,
      lists = lists,
    )
  }

  private fun build(config: JSONObject): BlockPolicy {
    val lists = LinkedHashMap<String, Set<String>>()
    val wanted = config.optJSONArray("lists") ?: JSONArray()
    val ids = mutableSetOf<String>()
    for (i in 0 until wanted.length()) {
      val entry = wanted.getJSONObject(i)
      val id = entry.getString("id")
      ids += id
      val domains = loadedLists.getOrPut(id) { readList(id) }
      if (domains.isNotEmpty()) lists[entry.optString("name", id)] = domains
    }
    // Free lists that were switched off.
    loadedLists.keys.retainAll(ids)
    return parseConfig(config, lists)
  }

  private fun listFile(id: String): File? {
    val base = dir ?: return null
    // Ids come from the app, but never let one escape the folder.
    val safe = id.replace(Regex("[^A-Za-z0-9_-]"), "_")
    return File(File(base, LIST_DIR).apply { mkdirs() }, "$safe.txt")
  }

  private fun readList(id: String): Set<String> {
    val file = listFile(id) ?: return emptySet()
    if (!file.exists()) return emptySet()
    return try {
      file.useLines { lines -> lines.filter { it.isNotBlank() }.toHashSet() }
    } catch (e: Exception) {
      Log.w(TAG, "Could not read blocklist $id", e)
      emptySet()
    }
  }

  /**
   * Downloads each list ({id, url} objects) and saves its domains. Returns,
   * per list, {id, count, updatedAt} or {id, error}. Takes a while: call it
   * off the main thread.
   */
  fun download(listsJson: String): String {
    val requests = JSONArray(listsJson)
    val results = JSONArray()
    for (i in 0 until requests.length()) {
      val request = requests.getJSONObject(i)
      val id = request.getString("id")
      val result = JSONObject().put("id", id)
      try {
        val domains = fetch(request.getString("url"))
        if (domains.isEmpty()) throw IllegalStateException("No domains found in the list")
        val file = listFile(id) ?: throw IllegalStateException("Storage not ready")
        file.writeText(domains.joinToString("\n", postfix = "\n"))
        synchronized(this) { loadedLists[id] = domains }
        result.put("count", domains.size).put("updatedAt", System.currentTimeMillis())
      } catch (e: Exception) {
        Log.w(TAG, "Could not download blocklist $id", e)
        result.put("error", e.message ?: e.javaClass.simpleName)
      }
      results.put(result)
    }
    return results.toString()
  }

  /** Forgets downloaded lists that are no longer subscribed to. */
  fun deleteListsExcept(keepIds: Collection<String>) {
    val keep = keepIds.mapNotNull { listFile(it)?.name }.toSet()
    val folder = dir?.let { File(it, LIST_DIR) } ?: return
    folder.listFiles()?.forEach { if (it.name !in keep) it.delete() }
    synchronized(this) { loadedLists.keys.retainAll(keepIds.toSet()) }
  }

  private fun fetch(url: String): Set<String> {
    val parsed = URL(url)
    require(parsed.protocol == "https" || parsed.protocol == "http") { "Only web addresses can be used" }
    val connection = parsed.openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    connection.instanceFollowRedirects = true
    connection.setRequestProperty("User-Agent", "NetScan")
    try {
      val code = connection.responseCode
      if (code !in 200..299) throw IllegalStateException("The server answered $code")
      if (connection.contentLengthLong > MAX_DOWNLOAD_BYTES) {
        throw IllegalStateException("The list is too large")
      }
      return connection.inputStream.bufferedReader().useLines { lines ->
        var bytes = 0L
        BlocklistParser.parse(
          lines.onEach {
            bytes += it.length + 1
            if (bytes > MAX_DOWNLOAD_BYTES) throw IllegalStateException("The list is too large")
          },
          MAX_LIST_DOMAINS,
        )
      }
    } finally {
      connection.disconnect()
    }
  }
}
