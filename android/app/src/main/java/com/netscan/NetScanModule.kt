package com.netscan

import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.Process
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.netscan.vpn.AllTime
import com.netscan.vpn.Alerts
import com.netscan.vpn.BlockStore
import com.netscan.vpn.ConnectionLog
import com.netscan.vpn.DnsVpnService
import com.netscan.vpn.EventLog
import com.netscan.vpn.MonitorOptions
import org.json.JSONArray
import org.json.JSONObject

class NetScanModule(private val context: ReactApplicationContext) : NativeNetScanSpec(context) {
  private var permissionPromise: Promise? = null

  private val activityListener =
    object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != VPN_REQUEST) return
        permissionPromise?.resolve(resultCode == Activity.RESULT_OK)
        permissionPromise = null
      }
    }

  init {
    context.addActivityEventListener(activityListener)
    EventLog.init(context)
    ConnectionLog.init(context)
    AllTime.init(context)
    BlockStore.init(context)
    MonitorOptions.load(context)
    Alerts.init(context)
  }

  override fun getName() = NAME

  override fun requestPermission(promise: Promise) {
    val intent = VpnService.prepare(context)
    if (intent == null) {
      promise.resolve(true)
      return
    }
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("no_activity", "NetScan is not in the foreground")
      return
    }
    permissionPromise?.resolve(false)
    permissionPromise = promise
    activity.startActivityForResult(intent, VPN_REQUEST)
  }

  override fun start(promise: Promise) {
    if (VpnService.prepare(context) != null) {
      promise.reject("no_permission", "VPN permission has not been granted")
      return
    }
    try {
      DnsVpnService.start(context)
      MonitorOptions.setWantRunning(context, true)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("start_failed", e.message, e)
    }
  }

  override fun stop(promise: Promise) {
    MonitorOptions.setWantRunning(context, false)
    if (DnsVpnService.Status.running) DnsVpnService.stop(context)
    promise.resolve(null)
  }

  override fun getStatus(promise: Promise) {
    val status = DnsVpnService.Status
    promise.resolve(
      JSONObject()
        .put("running", status.running)
        .put("startedAt", if (status.running) status.startedAt else JSONObject.NULL)
        .put("lastError", status.lastError ?: JSONObject.NULL)
        .put("upstream", JSONArray(status.upstream))
        .put("privateDnsStrict", status.privateDnsStrict)
        .put("sdk", Build.VERSION.SDK_INT)
        .put("mode", if (MonitorOptions.captureAll) "all" else "dns")
        .put("capturing", status.running && status.capturing)
        .put("reverseDns", MonitorOptions.reverseDns)
        .put("autoStart", MonitorOptions.autoStart)
        .put("alerts", MonitorOptions.alerts)
        .put("notificationStats", MonitorOptions.notificationStats)
        .put("notificationsAllowed", notificationsAllowed())
        .put("blockPausedUntil", BlockStore.policy.pausedUntil)
        .put("blockPausedBy", BlockStore.pausedBy ?: JSONObject.NULL)
        .put("openConnections", ConnectionLog.openCount())
        .put("totals", AllTime.toJson())
        .toString(),
    )
  }

  override fun getEvents(afterId: Double, limit: Double, promise: Promise) {
    promise.resolve(EventLog.since(afterId.toLong(), limit.toInt()))
  }

  override fun clearEvents(promise: Promise) {
    EventLog.clear()
    ConnectionLog.clear()
    AllTime.clear()
    promise.resolve(null)
  }

  override fun setWatchList(json: String, promise: Promise) {
    try {
      Alerts.setWatchList(context, json)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("bad_watch_list", e.message, e)
    }
  }

  private fun notificationsAllowed(): Boolean =
    try {
      context.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()
    } catch (_: Exception) {
      true
    }

  override fun openNotificationSettings(promise: Promise) {
    try {
      val intent =
        Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("no_settings", e.message, e)
    }
  }

  override fun getConnections(afterSeq: Double, limit: Double, promise: Promise) {
    promise.resolve(ConnectionLog.since(afterSeq.toLong(), limit.toInt()))
  }

  override fun setMonitorOptions(json: String, promise: Promise) {
    try {
      val modeChanged = MonitorOptions.save(context, json)
      if (modeChanged && DnsVpnService.Status.running) DnsVpnService.restart(context)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("bad_options", e.message, e)
    }
  }

  override fun setBlockConfig(json: String, promise: Promise) {
    try {
      BlockStore.apply(json)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("bad_config", e.message, e)
    }
  }

  override fun downloadBlocklists(json: String, promise: Promise) {
    // Downloads take seconds: keep them off the module's thread.
    Thread({
      try {
        promise.resolve(BlockStore.download(json))
      } catch (e: Exception) {
        promise.reject("download_failed", e.message, e)
      }
    }, "NetScanBlocklists").start()
  }

  override fun deleteBlocklistsExcept(json: String, promise: Promise) {
    try {
      val ids = JSONArray(json)
      BlockStore.deleteListsExcept((0 until ids.length()).map { ids.getString(it) })
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("delete_failed", e.message, e)
    }
  }

  override fun getApps(uids: ReadableArray, promise: Promise) {
    val pm = context.packageManager
    val out = JSONArray()
    for (i in 0 until uids.size()) {
      out.put(describeUid(pm, uids.getDouble(i).toInt()))
    }
    promise.resolve(out.toString())
  }

  private fun describeUid(pm: PackageManager, uid: Int): JSONObject {
    val result = JSONObject().put("uid", uid)
    val packages = if (uid >= 0) pm.getPackagesForUid(uid).orEmpty() else emptyArray()
    if (packages.isEmpty()) {
      return result
        .put("label", systemUidLabel(uid))
        .put("packages", JSONArray())
        .put("system", uid in 0 until Process.FIRST_APPLICATION_UID)
        .put("installer", JSONObject.NULL)
    }
    val main = packages.first()
    val info: ApplicationInfo? =
      try {
        pm.getApplicationInfo(main, 0)
      } catch (_: PackageManager.NameNotFoundException) {
        null
      }
    // Apps sharing a uid (often system ones) are listed together.
    val label =
      if (packages.size > 1 && uid < Process.FIRST_APPLICATION_UID) systemUidLabel(uid)
      else info?.let { pm.getApplicationLabel(it).toString() } ?: main
    return result
      .put("label", label)
      .put("packages", JSONArray(packages.toList()))
      .put("system", info != null && (info.flags and ApplicationInfo.FLAG_SYSTEM) != 0)
      .put("installer", installerOf(pm, main) ?: JSONObject.NULL)
  }

  private fun installerOf(pm: PackageManager, packageName: String): String? =
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        pm.getInstallSourceInfo(packageName).installingPackageName
      } else {
        @Suppress("DEPRECATION") pm.getInstallerPackageName(packageName)
      }
    } catch (_: Exception) {
      null
    }

  private fun systemUidLabel(uid: Int): String =
    when (uid) {
      DnsVpnService.UID_UNKNOWN -> "Unknown app"
      0 -> "Android system (root)"
      Process.SYSTEM_UID -> "Android system"
      1051 -> "Android DNS resolver"
      else -> "System uid $uid"
    }

  companion object {
    const val NAME = "NetScan"
    private const val VPN_REQUEST = 0x4e53
  }
}
