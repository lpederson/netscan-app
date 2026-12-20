package com.netscan.vpn

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Every DNS lookup the monitor has seen, newest last. Shared by the VPN
 * service (which adds to it) and the React Native module (which reads it);
 * both run in the app's one process. Kept in the app's private files, so the
 * history survives restarts, and never sent anywhere.
 */
object EventLog {
  private const val TAG = "NetScanEventLog"
  private const val MAX_EVENTS = 20_000
  private const val FILE_NAME = "dns-events.jsonl"

  private val events = ArrayDeque<JSONObject>()
  private var nextId = 1L
  private var file: File? = null
  /** Lines appended since the file was last rewritten. */
  private var appended = 0

  @Synchronized
  fun init(context: Context) {
    if (file != null) return
    val f = File(context.filesDir, FILE_NAME)
    file = f
    if (!f.exists()) return
    try {
      f.forEachLine { line ->
        if (line.isNotBlank()) {
          val event = JSONObject(line)
          events.addLast(event)
          if (events.size > MAX_EVENTS) events.removeFirst()
          nextId = maxOf(nextId, event.optLong("id") + 1)
        }
      }
      // Apps keep answers cached across a restart of NetScan: name their
      // addresses from the saved lookups too.
      for (event in events) {
        val addresses = event.optJSONArray("addresses") ?: continue
        HostNames.recordLookup(
          event.optInt("uid", -1),
          event.optString("domain"),
          (0 until addresses.length()).map { addresses.getString(it) },
        )
      }
    } catch (e: Exception) {
      // A line cut short by a crash: keep what was read.
      Log.w(TAG, "Could not read the whole history", e)
    }
  }

  @Synchronized
  fun add(
    time: Long,
    uid: Int,
    question: DnsQuestion,
    answer: DnsAnswer?,
    /** Why NetScan blocked the lookup; null if it went ahead. */
    blocked: String? = null,
    /** The DNS server the app chose itself, if it didn't use the phone's. */
    server: String? = null,
  ) {
    val event =
      JSONObject()
        .put("id", nextId++)
        .put("time", time)
        .put("uid", uid)
        .put("domain", question.name)
        .put("type", DnsMessage.typeName(question.type))
        // -1: no answer from the upstream DNS server.
        .put("rcode", answer?.rcode ?: -1)
        .put("addresses", JSONArray(answer?.addresses ?: emptyList<String>()))
        .put("cnames", JSONArray(answer?.cnames ?: emptyList<String>()))
        .put("blocked", blocked ?: JSONObject.NULL)
    if (server != null) event.put("server", server)
    events.addLast(event)
    if (events.size > MAX_EVENTS) events.removeFirst()
    AllTime.lookup(uid, blocked != null)
    persist(event)
  }

  /** Up to [limit] events after id [afterId], oldest first, as a JSON array. */
  @Synchronized
  fun since(afterId: Long, limit: Int): String {
    val out = JSONArray()
    for (event in events) {
      if (event.optLong("id") > afterId) {
        out.put(event)
        if (out.length() >= limit) break
      }
    }
    return out.toString()
  }

  /** Lookups since [time], and how many of them were blocked. */
  @Synchronized
  fun countSince(time: Long, apps: MutableSet<Int>? = null): Pair<Int, Int> {
    var lookups = 0
    var blocked = 0
    for (event in events) {
      if (event.optLong("time") < time) continue
      lookups++
      apps?.add(event.optInt("uid"))
      if (!event.isNull("blocked")) blocked++
    }
    return lookups to blocked
  }

  /** When the oldest kept lookup happened, if any. */
  @Synchronized
  fun firstTime(): Long? = events.firstOrNull()?.optLong("time")

  @Synchronized
  fun clear() {
    events.clear()
    appended = 0
    file?.delete()
  }

  private fun persist(event: JSONObject) {
    val f = file ?: return
    try {
      if (appended >= MAX_EVENTS / 2) {
        // Rewrite with only the kept events, so the file stays bounded.
        f.writeText(events.joinToString("\n", postfix = "\n"))
        appended = 0
      } else {
        f.appendText(event.toString() + "\n")
        appended++
      }
    } catch (e: Exception) {
      Log.w(TAG, "Could not save a lookup", e)
    }
  }
}
