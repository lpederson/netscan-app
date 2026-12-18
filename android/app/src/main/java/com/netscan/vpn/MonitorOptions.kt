package com.netscan.vpn

import android.content.Context
import org.json.JSONObject

/** How the monitor runs, chosen in the app's settings. */
object MonitorOptions {
  private const val PREFS = "netscan-monitor"

  /** Route all traffic through NetScan (true), or only DNS lookups. */
  @Volatile var captureAll = true
    private set
  /** Look up the reverse-DNS names of addresses. */
  @Volatile var reverseDns = true
    private set
  /** Start monitoring again after a reboot or an update, if it was on. */
  @Volatile var autoStart = true
    private set
  /** Notify when an app contacts a dangerous server. */
  @Volatile var alerts = true
    private set
  /** Show live counts (lookups, connections, data) in the monitoring notification. */
  @Volatile var notificationStats = true
    private set

  fun load(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    captureAll = prefs.getString("mode", "all") == "all"
    reverseDns = prefs.getBoolean("reverseDns", true)
    autoStart = prefs.getBoolean("autoStart", true)
    alerts = prefs.getBoolean("alerts", true)
    notificationStats = prefs.getBoolean("notificationStats", true)
    HostNames.reverseEnabled = reverseDns
  }

  /** Whether the user wants monitoring on (set by Start, cleared by Stop). */
  fun wantRunning(context: Context): Boolean =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("wantRunning", false)

  fun setWantRunning(context: Context, on: Boolean) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("wantRunning", on).apply()
  }

  /** Saves {"mode": "all"|"dns", "reverseDns": bool, "autoStart": bool}; true if the mode changed. */
  fun save(context: Context, json: String): Boolean {
    val o = JSONObject(json)
    val mode = if (o.optString("mode", "all") == "dns") "dns" else "all"
    val changed = (mode == "all") != captureAll
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString("mode", mode)
      .putBoolean("reverseDns", o.optBoolean("reverseDns", true))
      .putBoolean("autoStart", o.optBoolean("autoStart", true))
      .putBoolean("alerts", o.optBoolean("alerts", true))
      .putBoolean("notificationStats", o.optBoolean("notificationStats", true))
      .apply()
    notificationStats = o.optBoolean("notificationStats", true)
    alerts = o.optBoolean("alerts", true)
    autoStart = o.optBoolean("autoStart", true)
    captureAll = mode == "all"
    reverseDns = o.optBoolean("reverseDns", true)
    HostNames.reverseEnabled = reverseDns
    return changed
  }
}
