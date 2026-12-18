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

  fun load(context: Context) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    captureAll = prefs.getString("mode", "all") == "all"
    reverseDns = prefs.getBoolean("reverseDns", true)
    HostNames.reverseEnabled = reverseDns
  }

  /** Saves {"mode": "all"|"dns", "reverseDns": bool}; true if the mode changed. */
  fun save(context: Context, json: String): Boolean {
    val o = JSONObject(json)
    val mode = if (o.optString("mode", "all") == "dns") "dns" else "all"
    val changed = (mode == "all") != captureAll
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString("mode", mode)
      .putBoolean("reverseDns", o.optBoolean("reverseDns", true))
      .apply()
    captureAll = mode == "all"
    reverseDns = o.optBoolean("reverseDns", true)
    HostNames.reverseEnabled = reverseDns
    return changed
  }
}
