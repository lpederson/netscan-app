package com.netscan.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd
import android.util.Log
import com.netscan.MainActivity
import com.netscan.R
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * The monitor: a VPN on the phone itself. The VPN tells Android to use
 * [DNS_ADDRESS] as the DNS server, so every app's lookups arrive here; each
 * is recorded with the app that made it (and blocked or sent on to the DNS
 * server of the real network).
 *
 * In "all connections" mode ([MonitorOptions.captureAll]) every other packet
 * comes through the VPN too, and [Forwarder] carries the connections while
 * recording them. In "lookups only" mode only the DNS address is routed into
 * the VPN, and all other traffic goes out as usual.
 */
class DnsVpnService : VpnService() {
  private var tunnel: ParcelFileDescriptor? = null
  private var reader: Thread? = null
  private var workers: ExecutorService? = null
  private var output: FileOutputStream? = null
  private var upstreamCache: List<InetAddress> = emptyList()
  private var upstreamCheckedAt = 0L
  private val packagesByUid = ConcurrentHashMap<Int, List<String>>()
  private var forwarder: Forwarder? = null
  private var ticker: ScheduledExecutorService? = null
  @Volatile private var lastNotification = ""

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      // Stopped on purpose (the app or the notification): stay off.
      MonitorOptions.setWantRunning(this, false)
      shutDown()
      return START_NOT_STICKY
    }
    if (intent?.action == ACTION_PAUSE) {
      BlockStore.pauseFromNotification(intent.getLongExtra(EXTRA_UNTIL, 0))
      refreshNotification()
      return START_STICKY
    }
    if (intent?.action == ACTION_RESTART) {
      if (tunnel != null) {
        closeTunnel()
        startUp()
      }
      return START_STICKY
    }
    if (tunnel == null) startUp()
    return START_STICKY
  }

  override fun onRevoke() {
    // The user turned the VPN off in Settings, or another VPN took over:
    // don't start again by itself.
    MonitorOptions.setWantRunning(this, false)
    shutDown()
    super.onRevoke()
  }

  override fun onDestroy() {
    closeTunnel()
    super.onDestroy()
  }

  private fun startUp() {
    EventLog.init(this)
    ConnectionLog.init(this)
    AllTime.init(this)
    BlockStore.init(this)
    MonitorOptions.load(this)
    Alerts.init(this)
    val captureAll = MonitorOptions.captureAll
    showNotification(captureAll)
    val pfd =
      try {
        val builder =
          Builder()
            .setSession(if (captureAll) "NetScan (all connections)" else "NetScan (lookups)")
            .addAddress(VPN_ADDRESS, 32)
            .addAddress(VPN_ADDRESS_V6, 128)
            .addDnsServer(DNS_ADDRESS)
            .setMtu(Forwarder.MTU)
            // NetScan's own connections (to the real servers) skip the VPN.
            .addDisallowedApplication(packageName)
            // Non-blocking, so the reader can notice the tunnel closing.
            .setBlocking(false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          // Metered only when the real network is.
          builder.setMetered(false)
        }
        if (captureAll) {
          builder.addRoute("0.0.0.0", 0).addRoute("::", 0)
        } else {
          // A VPN with no IPv6 route makes Android block all IPv6 traffic
          // (so it can't leak around the VPN). One unused IPv6 route stops
          // that, and the phone's IPv6 traffic goes out as usual.
          builder.addRoute(DNS_ADDRESS, 32).addRoute(UNUSED_ROUTE_V6, 128)
        }
        builder.establish()
      } catch (e: Exception) {
        Log.e(TAG, "Could not start the VPN", e)
        null
      }
    if (pfd == null) {
      // No VPN permission (it was revoked since prepare()).
      Status.lastError = "Android did not allow the VPN to start"
      shutDown()
      return
    }
    tunnel = pfd
    output = FileOutputStream(pfd.fileDescriptor)
    workers = Executors.newFixedThreadPool(8)
    forwarder = if (captureAll) Forwarder(forwarderHost) else null
    Status.capturing = captureAll
    Status.running = true
    Status.startedAt = System.currentTimeMillis()
    Status.lastError = null
    reader = Thread({ readLoop(pfd) }, "NetScanTunnel").apply { start() }
  }

  private fun shutDown() {
    closeTunnel()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun closeTunnel() {
    Status.running = false
    reader?.interrupt()
    reader = null
    workers?.shutdownNow()
    workers = null
    forwarder?.stop()
    forwarder = null
    ticker?.shutdownNow()
    ticker = null
    AllTime.save()
    lastNotification = ""
    try {
      tunnel?.close()
    } catch (_: IOException) {}
    tunnel = null
    output = null
  }

  private fun readLoop(pfd: ParcelFileDescriptor) {
    val input = FileInputStream(pfd.fileDescriptor)
    val buffer = ByteArray(32767)
    val poll = arrayOf(StructPollfd().apply {
      fd = pfd.fileDescriptor
      events = OsConstants.POLLIN.toShort()
    })
    while (!Thread.currentThread().isInterrupted) {
      val length =
        try {
          // Wake at least once a second to see whether to stop.
          if (Os.poll(poll, 1000) == 0) continue
          input.read(buffer)
        } catch (e: Exception) {
          break // the tunnel was closed
        }
      if (length <= 0) continue
      try {
        handlePacket(buffer, length)
      } catch (e: Exception) {
        // One bad packet must not stop the monitor (or crash the app).
        Log.w(TAG, "Could not handle a packet", e)
      }
    }
  }

  private fun handlePacket(buffer: ByteArray, length: Int) {
    val packet = UdpPacket.parse(buffer, length)
    // Lookups, to NetScan's DNS address or (when capturing) any server.
    val question = packet?.takeIf { it.dstPort == 53 }?.let { DnsMessage.parseQuestion(it.payload) }
    if (packet == null || question == null) {
      forwarder?.submit(buffer.copyOf(length))
      return
    }
    // Ask now, while the app's socket still exists.
    val uid = ownerUid(packet)
    val time = System.currentTimeMillis()
    try {
      workers?.execute { forwardSafely(packet, question, uid, time) }
    } catch (_: java.util.concurrent.RejectedExecutionException) {
      // Shutting down.
    }
  }

  /** An exception on a worker thread would crash the app: report it instead. */
  private fun forwardSafely(packet: UdpPacket, question: DnsQuestion, uid: Int, time: Long) {
    try {
      forward(packet, question, uid, time)
    } catch (e: Exception) {
      Log.e(TAG, "Could not forward a lookup of ${question.name}", e)
      Status.lastError = "Could not forward a lookup: ${e.message}"
    }
  }

  private fun ownerUid(packet: UdpPacket): Int {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return UID_UNKNOWN
    return try {
      val cm = getSystemService(ConnectivityManager::class.java)
      cm.getConnectionOwnerUid(
        OsConstants.IPPROTO_UDP,
        InetSocketAddress(packet.srcInet, packet.srcPort),
        InetSocketAddress(packet.dstInet, packet.dstPort),
      )
    } catch (e: Exception) {
      UID_UNKNOWN
    }
  }

  private fun forward(packet: UdpPacket, question: DnsQuestion, uid: Int, time: Long) {
    val policy = BlockStore.policy
    val packages = if (policy.isActive(time)) packagesOf(uid) else emptyList()
    val decision = policy.decide(question.name, uid, packages, time)
    Alerts.check(uid, question.name, decision?.block == true, ::appLabel)
    if (decision?.block == true) {
      answerBlocked(packet, question, policy, uid, time, decision.reason, null)
      return
    }
    var reply: ByteArray? = null
    // A lookup sent straight to a server of the app's choosing goes there.
    val servers = if (packet.dstInet.hostAddress == DNS_ADDRESS) upstreamServers() else listOf(packet.dstInet)
    for (server in servers) {
      reply = ask(server, packet.payload)
      if (reply != null) break
    }
    val answer = reply?.let { DnsMessage.parseAnswer(it) }
    // A name that is an alias of a blocked one (a tracker given a
    // first-party name) is blocked too, unless the name itself is allowed.
    if (policy.uncloak && answer != null && decision == null) {
      for (cname in answer.cnames) {
        val hidden = policy.decide(cname, uid, packages, time)
        if (hidden?.block == true) {
          answerBlocked(packet, question, policy, uid, time, "Alias of $cname · ${hidden.reason}", answer)
          return
        }
      }
    }
    if (answer != null) HostNames.recordLookup(uid, question.name, answer.addresses)
    EventLog.add(time, uid, question, answer, server = ownServer(packet))
    if (reply == null) return // the app's resolver will retry or give up
    write(UdpPacket.buildReply(packet, reply))
  }

  private fun answerBlocked(
    packet: UdpPacket,
    question: DnsQuestion,
    policy: BlockPolicy,
    uid: Int,
    time: Long,
    reason: String,
    answer: DnsAnswer?,
  ) {
    val reply = DnsMessage.blockedReply(packet.payload, question, policy.nullAddress)
    EventLog.add(
      time,
      uid,
      question,
      DnsAnswer(
        rcode = if (policy.nullAddress) 0 else DnsMessage.RCODE_NXDOMAIN,
        addresses = emptyList(),
        cnames = answer?.cnames ?: emptyList(),
      ),
      blocked = reason,
      server = ownServer(packet),
    )
    write(UdpPacket.buildReply(packet, reply))
  }

  /** The server the app sent a lookup to, when it isn't the phone's own. */
  private fun ownServer(packet: UdpPacket): String? =
    packet.dstInet.hostAddress.takeIf { it != DNS_ADDRESS }

  private val forwarderHost =
    object : Forwarder.Host {
      override fun protect(socket: java.net.Socket) = this@DnsVpnService.protect(socket)
      override fun protect(socket: DatagramSocket) = this@DnsVpnService.protect(socket)
      override fun protect(fd: java.io.FileDescriptor): Boolean =
        // protect() takes an fd number: a duplicate marks the same socket.
        ParcelFileDescriptor.dup(fd).use { this@DnsVpnService.protect(it.fd) }
      override fun ownerUid(protocol: Int, src: InetSocketAddress, dst: InetSocketAddress): Int =
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) UID_UNKNOWN
        else try {
          getSystemService(ConnectivityManager::class.java).getConnectionOwnerUid(protocol, src, dst)
        } catch (_: Exception) {
          UID_UNKNOWN
        }
      override fun packagesOf(uid: Int) = this@DnsVpnService.packagesOf(uid)
      override fun sawName(uid: Int, name: String, blocked: Boolean) =
        Alerts.check(uid, name, blocked, ::appLabel)
      override fun write(packet: ByteArray) = this@DnsVpnService.write(packet)
      override fun redirect(address: InetAddress, port: Int): InetSocketAddress? =
        when {
          address.hostAddress != DNS_ADDRESS -> InetSocketAddress(address, port)
          // DNS over TCP (for big answers) to NetScan's address: the real server.
          port == 53 -> InetSocketAddress(upstreamServers().first(), port)
          // Anything else, such as Android probing for encrypted DNS (which
          // would hide lookups from NetScan), is refused.
          else -> null
        }
    }

  private fun write(packet: ByteArray) {
    try {
      output?.let { synchronized(it) { it.write(packet) } }
    } catch (_: IOException) {}
  }

  /** The app's name, for alerts. */
  private fun appLabel(uid: Int): String {
    val pkg = packagesOf(uid).firstOrNull() ?: return "An app"
    return try {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
      pkg
    }
  }

  /** Package names of the app with [uid], for rules that spare an app's own company. */
  private fun packagesOf(uid: Int): List<String> {
    if (uid < 0) return emptyList()
    return packagesByUid.getOrPut(uid) {
      try {
        packageManager.getPackagesForUid(uid)?.toList().orEmpty()
      } catch (_: Exception) {
        emptyList()
      }
    }
  }

  private fun ask(server: InetAddress, query: ByteArray): ByteArray? =
    try {
      DatagramSocket().use { socket ->
        protect(socket)
        socket.soTimeout = 4000
        socket.send(DatagramPacket(query, query.size, server, 53))
        val buffer = ByteArray(4096)
        val response = DatagramPacket(buffer, buffer.size)
        socket.receive(response)
        buffer.copyOf(response.length)
      }
    } catch (e: IOException) {
      null
    }

  /**
   * The DNS servers of the network the phone is really on (NetScan is left
   * out of its own VPN, so its default network is that one), then a public
   * server in case they don't answer.
   */
  @Synchronized
  private fun upstreamServers(): List<InetAddress> {
    val now = System.currentTimeMillis()
    if (now - upstreamCheckedAt > 15_000 || upstreamCache.isEmpty()) {
      val props =
        try {
          val cm = getSystemService(ConnectivityManager::class.java)
          cm.activeNetwork?.let { cm.getLinkProperties(it) }
        } catch (e: Exception) {
          // Without the network's own servers, the public one still works.
          Log.w(TAG, "Could not read the network's DNS servers", e)
          null
        }
      val servers = props?.dnsServers.orEmpty().filter { it.hostAddress != DNS_ADDRESS }
      upstreamCache = servers + InetAddress.getByName(FALLBACK_DNS)
      upstreamCheckedAt = now
      Status.upstream = upstreamCache.mapNotNull { it.hostAddress }
      Status.privateDnsStrict =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && props?.privateDnsServerName != null
    }
    return upstreamCache
  }

  private fun showNotification(captureAll: Boolean) {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Service status", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while the NetScan service is active, with what it has seen and blocked"
          setShowBadge(false)
        },
      )
    }
    val notification = buildNotification(captureAll)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    // Keep the counts fresh; only changed text is posted again.
    ticker?.shutdownNow()
    ticker =
      Executors.newSingleThreadScheduledExecutor().apply {
        scheduleWithFixedDelay({ refreshNotification() }, REFRESH_S, REFRESH_S, TimeUnit.SECONDS)
      }
  }

  private fun refreshNotification() {
    if (!Status.running) return
    // The ticker also saves the totals once counting goes quiet.
    AllTime.save()
    try {
      val notification = buildNotification(Status.capturing)
      val key = notification.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString() +
        notification.actions?.size
      if (key == lastNotification) return
      lastNotification = key
      getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification)
    } catch (e: Exception) {
      Log.w(TAG, "Could not update the notification", e)
    }
  }

  /**
   * Shown while the service is active: what passes through it, blocking, the
   * headline numbers since it started, and buttons.
   */
  private fun buildNotification(captureAll: Boolean): Notification {
    val now = System.currentTimeMillis()
    val policy = BlockStore.policy
    val blocking =
      when {
        !policy.enabled -> "Blocking off"
        !policy.isActive(now) -> "Blocking paused until ${clock(policy.pausedUntil)}"
        else -> "Blocking on"
      }
    val since = Status.startedAt
    val apps = HashSet<Int>()
    val (lookups, lookupsBlocked) = EventLog.countSince(since, apps)
    val totals = if (captureAll) ConnectionLog.totalsSince(since, apps) else null
    apps.remove(UID_UNKNOWN)
    val blocked = lookupsBlocked + (totals?.blocked ?: 0)
    val title = if (captureAll) "NetScan service active · all connections" else "NetScan service active · lookups only"

    val builder = notificationBuilder()
      .setSmallIcon(R.drawable.ic_shield)
      .setContentTitle(title)
      .setContentIntent(openApp(null))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_SERVICE)
      // On the lock screen, only that the service is on (not what apps did).
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .setPublicVersion(
        notificationBuilder()
          .setSmallIcon(R.drawable.ic_shield)
          .setContentTitle("NetScan service active")
          .setContentIntent(openApp(null))
          .build(),
      )
    if (MonitorOptions.notificationStats) {
      // Collapsed: one line. Expanded: the headline numbers.
      builder.setContentText("$blocking · ${count(blocked, "blocked", "blocked")} · ${count(apps.size, "app")}")
      val traffic =
        if (totals != null) {
          "${count(totals.connections, "connection")} from ${count(apps.size, "app")} · " +
            "↑ ${bytes(totals.bytesOut)} ↓ ${bytes(totals.bytesIn)}"
        } else {
          "${count(apps.size, "app")} seen"
        }
      builder.setStyle(
        Notification.BigTextStyle().bigText(
          "$blocking · ${count(blocked, "blocked", "blocked")}\n" +
            "$traffic\n" +
            "${count(lookups, "lookup")} since ${clock(since)}",
        ),
      )
    } else {
      val what =
        if (captureAll) "Every app's connections pass through NetScan"
        else "Every app's lookups pass through NetScan"
      builder.setContentText(blocking).setStyle(Notification.BigTextStyle().bigText("$blocking\n$what"))
    }
    // Android shows at most three buttons.
    if (policy.enabled && policy.isActive(now)) {
      builder.addAction(action("Pause 15 min", ACTION_PAUSE, 1, now + 15 * 60_000L))
    } else if (policy.enabled) {
      builder.addAction(action("Resume blocking", ACTION_PAUSE, 3, 0))
    }
    if (blocked > 0) {
      @Suppress("DEPRECATION")
      builder.addAction(Notification.Action.Builder(null, "Show blocked", openApp(BLOCKED_URL)).build())
    }
    builder.addAction(action("Stop service", ACTION_STOP, 4, 0))
    return builder.build()
  }

  private fun notificationBuilder(): Notification.Builder =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID)
    else @Suppress("DEPRECATION") Notification.Builder(this)

  /** Opens the app; with [url], on that screen (read by the app's Linking). */
  private fun openApp(url: String?): PendingIntent {
    val intent = Intent(this, MainActivity::class.java)
    if (url != null) intent.setAction(Intent.ACTION_VIEW).setData(android.net.Uri.parse(url))
    return PendingIntent.getActivity(this, if (url == null) 0 else 5, intent, PendingIntent.FLAG_IMMUTABLE)
  }

  private fun action(label: String, intentAction: String, code: Int, until: Long): Notification.Action {
    val intent = Intent(this, DnsVpnService::class.java).setAction(intentAction).putExtra(EXTRA_UNTIL, until)
    val pending = PendingIntent.getService(this, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    @Suppress("DEPRECATION")
    return Notification.Action.Builder(null, label, pending).build()
  }

  private fun clock(time: Long): String =
    java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(time))

  private fun count(n: Int, word: String, many: String = word + "s") =
    "${java.text.NumberFormat.getIntegerInstance().format(n)} ${if (n == 1) word else many}"

  /** Read by the React Native module. */
  object Status {
    @Volatile var running = false
    @Volatile var startedAt = 0L
    @Volatile var lastError: String? = null
    @Volatile var upstream: List<String> = emptyList()
    @Volatile var privateDnsStrict = false
    /** Capturing all connections (not only lookups). */
    @Volatile var capturing = false
  }

  companion object {
    private const val TAG = "NetScanVpn"
    const val ACTION_STOP = "com.netscan.STOP"
    const val ACTION_RESTART = "com.netscan.RESTART"
    const val ACTION_PAUSE = "com.netscan.PAUSE_BLOCKING"
    private const val EXTRA_UNTIL = "until"
    private const val REFRESH_S = 5L
    const val BLOCKED_URL = "netscan://blocked"

    /** "512 B", "3.4 MB". */
    fun bytes(n: Long): String {
      if (n < 1024) return "$n B"
      val units = listOf("KB", "MB", "GB", "TB")
      var value = n / 1024.0
      var unit = 0
      while (value >= 1024 && unit < units.size - 1) {
        value /= 1024
        unit++
      }
      return if (value < 10) String.format(java.util.Locale.US, "%.1f %s", value, units[unit])
      else "${Math.round(value)} ${units[unit]}"
    }
    const val UID_UNKNOWN = -1
    private const val VPN_ADDRESS = "10.111.222.1"
    private const val DNS_ADDRESS = "10.111.222.2"
    private const val VPN_ADDRESS_V6 = "fd00:6e73::1"
    private const val UNUSED_ROUTE_V6 = "fd00:6e73::2"
    private const val FALLBACK_DNS = "1.1.1.1"
    private const val CHANNEL_ID = "monitoring"
    private const val NOTIFICATION_ID = 1

    fun start(context: Context) {
      val intent = Intent(context, DnsVpnService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
      else context.startService(intent)
    }

    fun stop(context: Context) {
      context.startService(Intent(context, DnsVpnService::class.java).setAction(ACTION_STOP))
    }

    /** Applies a new mode: stops the VPN and starts it again. */
    fun restart(context: Context) {
      context.startService(Intent(context, DnsVpnService::class.java).setAction(ACTION_RESTART))
    }
  }
}
