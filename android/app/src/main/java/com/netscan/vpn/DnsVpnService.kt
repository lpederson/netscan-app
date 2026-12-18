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

/**
 * A VPN that carries only DNS. The VPN tells Android to use [DNS_ADDRESS] as
 * the DNS server and routes only that address into the tunnel, so every app's
 * lookups arrive here while all its other traffic goes out as usual. Each
 * lookup is recorded with the app that made it, then sent on to the DNS
 * server of the real network, and the answer is passed back.
 */
class DnsVpnService : VpnService() {
  private var tunnel: ParcelFileDescriptor? = null
  private var reader: Thread? = null
  private var workers: ExecutorService? = null
  private var output: FileOutputStream? = null
  private var upstreamCache: List<InetAddress> = emptyList()
  private var upstreamCheckedAt = 0L
  private val packagesByUid = ConcurrentHashMap<Int, List<String>>()

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      shutDown()
      return START_NOT_STICKY
    }
    if (tunnel == null) startUp()
    return START_STICKY
  }

  override fun onRevoke() {
    // The user turned the VPN off in Settings, or another VPN took over.
    shutDown()
    super.onRevoke()
  }

  override fun onDestroy() {
    closeTunnel()
    super.onDestroy()
  }

  private fun startUp() {
    EventLog.init(this)
    BlockStore.init(this)
    showNotification()
    val pfd =
      try {
        Builder()
          .setSession("NetScan DNS monitor")
          .addAddress(VPN_ADDRESS, 32)
          .addDnsServer(DNS_ADDRESS)
          .addRoute(DNS_ADDRESS, 32)
          // A VPN with no IPv6 route makes Android block all IPv6 traffic
          // (so it can't leak around the VPN). One unused IPv6 route stops
          // that, and the phone's IPv6 traffic goes out as usual.
          .addAddress(VPN_ADDRESS_V6, 128)
          .addRoute(UNUSED_ROUTE_V6, 128)
          // NetScan's own lookups (to the real DNS server) skip the tunnel.
          .addDisallowedApplication(packageName)
          // Non-blocking, so the reader can notice the tunnel closing.
          .setBlocking(false)
          .establish()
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
    val packet = UdpPacket.parse(buffer, length) ?: return
    if (packet.dstPort != 53) return
    val question = DnsMessage.parseQuestion(packet.payload) ?: return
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
    if (decision?.block == true) {
      answerBlocked(packet, question, policy, uid, time, decision.reason, null)
      return
    }
    var reply: ByteArray? = null
    for (server in upstreamServers()) {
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
    EventLog.add(time, uid, question, answer)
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
    )
    write(UdpPacket.buildReply(packet, reply))
  }

  private fun write(packet: ByteArray) {
    try {
      output?.let { synchronized(it) { it.write(packet) } }
    } catch (_: IOException) {}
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

  private fun showNotification() {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Monitoring", NotificationManager.IMPORTANCE_LOW),
      )
    }
    val open =
      PendingIntent.getActivity(
        this,
        0,
        Intent(this, MainActivity::class.java),
        PendingIntent.FLAG_IMMUTABLE,
      )
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID)
      else @Suppress("DEPRECATION") Notification.Builder(this)
    val notification =
      builder
        .setSmallIcon(R.drawable.ic_shield)
        .setContentTitle("NetScan is monitoring")
        .setContentText("Recording which apps look up which servers")
        .setContentIntent(open)
        .setOngoing(true)
        .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  /** Read by the React Native module. */
  object Status {
    @Volatile var running = false
    @Volatile var startedAt = 0L
    @Volatile var lastError: String? = null
    @Volatile var upstream: List<String> = emptyList()
    @Volatile var privateDnsStrict = false
  }

  companion object {
    private const val TAG = "NetScanVpn"
    const val ACTION_STOP = "com.netscan.STOP"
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
  }
}
