package com.netscan.vpn

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Running totals since the history was last cleared. The logs keep only the
 * latest lookups and connections; these counts are never trimmed.
 */
object AllTime {
  private const val TAG = "NetScanAllTime"
  private const val FILE_NAME = "totals.json"
  /** Saved at most this often while counting (and when the service stops). */
  private const val SAVE_MS = 10_000L

  private var lookups = 0L
  private var lookupsBlocked = 0L
  private var connections = 0L
  private var connectionsBlocked = 0L
  private var bytesOut = 0L
  private var bytesIn = 0L
  private val apps = HashSet<Int>()
  private var since = 0L

  private var file: File? = null
  private var dirty = false
  private var lastSave = 0L

  /** Reads the saved totals; the first time, counts what the logs still hold. */
  fun init(context: Context) {
    val f = File(context.filesDir, FILE_NAME)
    // Counted outside this object's lock: the logs call in while holding theirs.
    val seed =
      if (f.exists()) null
      else {
        val seen = HashSet<Int>()
        val (l, lb) = EventLog.countSince(0, seen)
        val c = ConnectionLog.totalsSince(0, seen)
        Triple(l to lb, c, seen)
      }
    synchronized(this) {
      if (file != null) return
      file = f
      if (seed == null) {
        try {
          val o = JSONObject(f.readText())
          lookups = o.optLong("lookups")
          lookupsBlocked = o.optLong("lookupsBlocked")
          connections = o.optLong("connections")
          connectionsBlocked = o.optLong("connectionsBlocked")
          bytesOut = o.optLong("bytesOut")
          bytesIn = o.optLong("bytesIn")
          since = o.optLong("since", System.currentTimeMillis())
          val saved = o.optJSONArray("apps") ?: JSONArray()
          for (i in 0 until saved.length()) apps += saved.getInt(i)
        } catch (e: Exception) {
          Log.w(TAG, "Could not read the totals", e)
          since = System.currentTimeMillis()
        }
      } else {
        val (lookupCounts, c, seen) = seed
        lookups = lookupCounts.first.toLong()
        lookupsBlocked = lookupCounts.second.toLong()
        connections = c.connections.toLong()
        connectionsBlocked = c.blocked.toLong()
        bytesOut = c.bytesOut
        bytesIn = c.bytesIn
        apps += seen
        since = minOf(EventLog.firstTime() ?: Long.MAX_VALUE, ConnectionLog.firstTime() ?: Long.MAX_VALUE)
          .takeIf { it != Long.MAX_VALUE } ?: System.currentTimeMillis()
        dirty = true
        save()
      }
    }
  }

  @Synchronized
  fun lookup(uid: Int, blocked: Boolean) {
    lookups++
    if (blocked) lookupsBlocked++
    apps += uid
    changed()
  }

  @Synchronized
  fun connectionOpened(uid: Int) {
    connections++
    if (uid >= 0) apps += uid
    changed()
  }

  /** A connection sent or received more, or was blocked. */
  @Synchronized
  fun connectionChanged(sent: Long, received: Long, nowBlocked: Boolean) {
    if (sent == 0L && received == 0L && !nowBlocked) return
    bytesOut += sent
    bytesIn += received
    if (nowBlocked) connectionsBlocked++
    changed()
  }

  @Synchronized
  fun clear() {
    lookups = 0
    lookupsBlocked = 0
    connections = 0
    connectionsBlocked = 0
    bytesOut = 0
    bytesIn = 0
    apps.clear()
    since = System.currentTimeMillis()
    dirty = true
    save()
  }

  @Synchronized
  fun toJson(): JSONObject =
    JSONObject()
      .put("lookups", lookups)
      .put("lookupsBlocked", lookupsBlocked)
      .put("connections", connections)
      .put("connectionsBlocked", connectionsBlocked)
      .put("bytesOut", bytesOut)
      .put("bytesIn", bytesIn)
      .put("apps", apps.size)
      .put("since", since)

  /** Writes the totals if they changed since the last save. */
  @Synchronized
  fun save() {
    if (!dirty) return
    val f = file ?: return
    try {
      val o = toJson().put("apps", JSONArray(apps.toList()))
      val tmp = File(f.parentFile, "$FILE_NAME.tmp")
      tmp.writeText(o.toString())
      tmp.renameTo(f)
      dirty = false
      lastSave = System.currentTimeMillis()
    } catch (e: Exception) {
      Log.w(TAG, "Could not save the totals", e)
    }
  }

  private fun changed() {
    dirty = true
    if (System.currentTimeMillis() - lastSave >= SAVE_MS) save()
  }
}
