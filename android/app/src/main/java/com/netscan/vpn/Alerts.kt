package com.netscan.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.netscan.MainActivity
import com.netscan.R
import org.json.JSONArray
import java.io.File

/**
 * Notifies the user the moment an app contacts a high-severity server
 * (stalkerware, location brokers, …), even while NetScan is closed. The
 * watch list comes from the app (src/alerts/watchList.ts) and is saved, so
 * alerts work after a restart. Each app and server alerts at most once a day.
 */
object Alerts {
  private const val TAG = "NetScanAlerts"
  private const val FILE_NAME = "watch-list.json"
  private const val PREFS = "netscan-alerts"
  private const val CHANNEL_ID = "alerts"
  private const val QUIET_MS = 24 * 60 * 60 * 1000L

  data class Entry(val suffix: String, val what: String, val name: String)

  @Volatile private var bySuffix: Map<String, Entry> = emptyMap()
  private var context: Context? = null

  @Synchronized
  fun init(context: Context) {
    if (this.context != null) return
    this.context = context.applicationContext
    val file = File(context.filesDir, FILE_NAME)
    if (file.exists()) {
      try {
        bySuffix = parse(file.readText())
      } catch (e: Exception) {
        Log.w(TAG, "Could not read the watch list", e)
      }
    }
  }

  /** Replaces and saves the watch list: [{suffix, what, name}]. */
  fun setWatchList(context: Context, json: String) {
    bySuffix = parse(json)
    File(context.filesDir, FILE_NAME).writeText(json)
  }

  fun parse(json: String): Map<String, Entry> {
    val array = JSONArray(json)
    val out = HashMap<String, Entry>()
    for (i in 0 until array.length()) {
      val o = array.getJSONObject(i)
      val suffix = o.getString("suffix").lowercase()
      out[suffix] = Entry(suffix, o.getString("what"), o.getString("name"))
    }
    return out
  }

  /** The watch entry [domain] falls under, if any. */
  fun match(domain: String, entries: Map<String, Entry> = bySuffix): Entry? {
    var name = domain.lowercase().trimEnd('.')
    if (name.endsWith(".onion")) return Entry("onion", "a Tor hidden service", "Tor")
    while (true) {
      entries[name]?.let { return it }
      val dot = name.indexOf('.')
      if (dot < 0) return null
      name = name.substring(dot + 1)
    }
  }

  /** Called for every name an app looks up or connects to. */
  fun check(uid: Int, domain: String, blocked: Boolean, label: (Int) -> String) {
    if (!MonitorOptions.alerts) return
    val entry = match(domain) ?: return
    val ctx = context ?: return
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val key = "$uid|${entry.suffix}"
    val now = System.currentTimeMillis()
    synchronized(this) {
      if (now - prefs.getLong(key, 0) < QUIET_MS) return
      prefs.edit().putLong(key, now).apply()
    }
    try {
      notify(ctx, key.hashCode(), label(uid), domain, entry, blocked)
    } catch (e: Exception) {
      Log.w(TAG, "Could not show an alert", e)
    }
  }

  private fun notify(ctx: Context, id: Int, app: String, domain: String, entry: Entry, blocked: Boolean) {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Alerts", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "When an app contacts a dangerous server"
        },
      )
    }
    val open = PendingIntent.getActivity(ctx, 1, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(ctx, CHANNEL_ID)
      else @Suppress("DEPRECATION") Notification.Builder(ctx)
    val text = "${entry.name}: $domain${if (blocked) " (blocked)" else ""}. Open NetScan to review the app."
    nm.notify(
      ALERT_ID_BASE + (id and 0xFFFF),
      builder
        .setSmallIcon(R.drawable.ic_shield)
        .setContentTitle("$app contacted ${entry.what}")
        .setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text))
        .setContentIntent(open)
        .setAutoCancel(true)
        .build(),
    )
  }

  private const val ALERT_ID_BASE = 0x10000
}
