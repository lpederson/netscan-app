package com.netscan.vpn

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Every connection the capture has seen, open ones included. A connection
 * is updated as data flows; each change gives it a new [Flow.seq], so the app
 * can ask for just what changed since its last look. Finished connections
 * are kept in the app's private files, so the history survives restarts.
 */
object ConnectionLog {
  private const val TAG = "NetScanConnections"
  private const val MAX_FLOWS = 5_000
  private const val FILE_NAME = "connections.jsonl"

  class Flow(
    val id: Long,
    val time: Long,
    val uid: Int,
    /** "tcp" or "udp". */
    val protocol: String,
    val ip: String,
    val port: Int,
  ) {
    var seq = 0L
    /** When it closed; 0 while open. */
    var end = 0L
    var bytesOut = 0L
    var bytesIn = 0L
    /** The name in the TLS ClientHello or HTTP Host header. */
    var sni: String? = null
    /** The name the app looked up that gave this address. */
    var lookup: String? = null
    /** The address's reverse-DNS name. */
    var ptr: String? = null
    /** Why NetScan blocked it. */
    var blocked: String? = null
    /** Why it failed (couldn't connect, reset). */
    var error: String? = null

    fun toJson(): JSONObject =
      JSONObject()
        .put("id", id)
        .put("seq", seq)
        .put("time", time)
        .put("end", if (end == 0L) JSONObject.NULL else end)
        .put("uid", uid)
        .put("protocol", protocol)
        .put("ip", ip)
        .put("port", port)
        .put("bytesOut", bytesOut)
        .put("bytesIn", bytesIn)
        .put("sni", sni ?: JSONObject.NULL)
        .put("lookup", lookup ?: JSONObject.NULL)
        .put("ptr", ptr ?: JSONObject.NULL)
        .put("blocked", blocked ?: JSONObject.NULL)
        .put("error", error ?: JSONObject.NULL)

    companion object {
      fun fromJson(o: JSONObject): Flow =
        Flow(o.getLong("id"), o.getLong("time"), o.getInt("uid"), o.getString("protocol"), o.getString("ip"), o.getInt("port")).apply {
          seq = o.optLong("seq")
          end = o.optLong("end", time)
          bytesOut = o.optLong("bytesOut")
          bytesIn = o.optLong("bytesIn")
          sni = o.optStringOrNull("sni")
          lookup = o.optStringOrNull("lookup")
          ptr = o.optStringOrNull("ptr")
          blocked = o.optStringOrNull("blocked")
          error = o.optStringOrNull("error")
        }

      private fun JSONObject.optStringOrNull(key: String): String? = if (isNull(key)) null else optString(key)
    }
  }

  /** By id, oldest first. */
  private val flows = LinkedHashMap<Long, Flow>()
  private var nextId = 1L
  private var nextSeq = 1L
  private var file: File? = null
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
          val flow = Flow.fromJson(JSONObject(line))
          flows[flow.id] = flow
          nextId = maxOf(nextId, flow.id + 1)
          nextSeq = maxOf(nextSeq, flow.seq + 1)
        }
      }
      trim()
    } catch (e: Exception) {
      Log.w(TAG, "Could not read the whole history", e)
    }
  }

  @Synchronized
  fun open(time: Long, uid: Int, protocol: String, ip: String, port: Int): Flow {
    val flow = Flow(nextId++, time, uid, protocol, ip, port)
    flow.seq = nextSeq++
    flows[flow.id] = flow
    trim()
    AllTime.connectionOpened(uid)
    return flow
  }

  /** Changes [flow] (under the log's lock) and marks it changed. */
  @Synchronized
  fun update(flow: Flow, change: (Flow) -> Unit) {
    val out = flow.bytesOut
    val into = flow.bytesIn
    val wasBlocked = flow.blocked != null
    change(flow)
    flow.seq = nextSeq++
    AllTime.connectionChanged(flow.bytesOut - out, flow.bytesIn - into, !wasBlocked && flow.blocked != null)
  }

  @Synchronized
  fun close(flow: Flow, time: Long, error: String? = null) {
    if (flow.end != 0L) return
    flow.end = time
    if (error != null && flow.error == null) flow.error = error
    flow.seq = nextSeq++
    persist(flow)
  }

  /** Names a reverse lookup found for [ip], on every connection to it. */
  @Synchronized
  fun setPtr(ip: String, name: String) {
    for (flow in flows.values) {
      if (flow.ip == ip && flow.ptr != name) {
        flow.ptr = name
        flow.seq = nextSeq++
      }
    }
  }

  /**
   * Connections changed after [afterSeq], up to [limit], in the order they
   * changed: {"flows": [...], "seq": the last one's seq}.
   */
  @Synchronized
  fun since(afterSeq: Long, limit: Int): String {
    val changed = flows.values.filter { it.seq > afterSeq }.sortedBy { it.seq }.take(limit)
    val out = JSONArray()
    changed.forEach { out.put(it.toJson()) }
    return JSONObject()
      .put("flows", out)
      .put("seq", changed.lastOrNull()?.seq ?: afterSeq)
      .toString()
  }

  /** When the oldest kept connection started, if any. */
  @Synchronized
  fun firstTime(): Long? = flows.values.firstOrNull()?.time

  @Synchronized
  fun clear() {
    // Open connections stay, so their traffic is still counted.
    flows.values.removeAll { it.end != 0L }
    appended = 0
    file?.delete()
  }

  class Totals(val connections: Int, val blocked: Int, val bytesOut: Long, val bytesIn: Long)

  /** Connections since [time]: how many, how many blocked, the data each way. */
  @Synchronized
  fun totalsSince(time: Long, apps: MutableSet<Int>? = null): Totals {
    var count = 0
    var blocked = 0
    var out = 0L
    var into = 0L
    for (flow in flows.values) {
      if (flow.time < time) continue
      count++
      if (flow.uid >= 0) apps?.add(flow.uid)
      if (flow.blocked != null) blocked++
      out += flow.bytesOut
      into += flow.bytesIn
    }
    return Totals(count, blocked, out, into)
  }

  @Synchronized
  fun openCount(): Int = flows.values.count { it.end == 0L }

  private fun trim() {
    if (flows.size <= MAX_FLOWS) return
    val iterator = flows.values.iterator()
    while (flows.size > MAX_FLOWS && iterator.hasNext()) {
      if (iterator.next().end != 0L) iterator.remove()
    }
  }

  private fun persist(flow: Flow) {
    val f = file ?: return
    try {
      if (appended >= MAX_FLOWS) {
        f.writeText(flows.values.filter { it.end != 0L }.joinToString("\n", postfix = "\n") { it.toJson().toString() })
        appended = 0
      } else {
        f.appendText(flow.toJson().toString() + "\n")
        appended++
      }
    } catch (e: Exception) {
      Log.w(TAG, "Could not save a connection", e)
    }
  }
}
