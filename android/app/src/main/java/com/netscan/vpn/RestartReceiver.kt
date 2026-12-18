package com.netscan.vpn

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.util.Log

/**
 * Starts monitoring again after the phone restarts or NetScan is updated
 * (an update stops the VPN), if it was on and the user wants that.
 */
class RestartReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    MonitorOptions.load(context)
    if (!MonitorOptions.autoStart || !MonitorOptions.wantRunning(context)) return
    // Only if VPN permission is still granted: no prompt can show from here.
    if (VpnService.prepare(context) != null) return
    try {
      DnsVpnService.start(context)
    } catch (e: Exception) {
      Log.w("NetScanRestart", "Could not restart monitoring", e)
    }
  }
}
