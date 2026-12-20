package com.netscan.vpn

import android.util.Log
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.ByteBuffer
import java.nio.channels.DatagramChannel
import java.nio.channels.SelectionKey
import java.nio.channels.Selector
import java.nio.channels.SocketChannel
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random

/**
 * Carries apps' connections when NetScan captures all traffic. Packets from
 * the VPN interface come in through [submit]; for each new TCP connection
 * NetScan opens its own socket to the same address (outside the VPN), and
 * plays the server's part toward the app: a small TCP that hands bytes
 * between the two. UDP is relayed datagram by datagram. Every connection is
 * recorded in [ConnectionLog], with the app, the address, the bytes each way
 * and the server name the app asked for.
 *
 * One thread does all the work, so the sessions need no locks.
 */
class Forwarder(private val host: Host) {
  interface Host {
    /** Keeps [socket] out of the VPN. */
    fun protect(socket: java.net.Socket): Boolean
    fun protect(socket: java.net.DatagramSocket): Boolean
    fun protect(fd: java.io.FileDescriptor): Boolean
    /** A connection named itself (SNI or Host): for alerts. */
    fun sawName(uid: Int, name: String, blocked: Boolean) {}
    fun ownerUid(protocol: Int, src: InetSocketAddress, dst: InetSocketAddress): Int
    fun packagesOf(uid: Int): List<String>
    /** Writes a packet to the VPN interface (to the app). */
    fun write(packet: ByteArray)
    /** Where to really send a connection to [address] (the VPN's own DNS address → a real server); null: refuse it. */
    fun redirect(address: InetAddress, port: Int): InetSocketAddress?
  }

  private val selector = Selector.open()
  private val inbox = ConcurrentLinkedQueue<ByteArray>()
  private val wakeQueued = AtomicBoolean(false)
  private val tcp = HashMap<String, TcpSession>()
  private val udp = HashMap<String, UdpSession>()
  /** The settings open connections were last checked against. */
  private var checkedGeneration = BlockStore.generation
  private val readBuffer = ByteBuffer.allocate(65_535)
  private val pings = PingRelay(host)
  @Volatile private var running = true
  private val thread = Thread({ loop() }, "NetScanForwarder").apply { start() }

  /** A packet from the VPN interface; [packet] is owned by the forwarder from now on. */
  fun submit(packet: ByteArray) {
    inbox.add(packet)
    if (wakeQueued.compareAndSet(false, true)) selector.wakeup()
  }

  fun stop() {
    running = false
    selector.wakeup()
    thread.join(2000)
  }

  private fun loop() {
    var lastTick = 0L
    try {
      while (running) {
        selector.select(TICK_MS)
        wakeQueued.set(false)
        while (true) {
          val packet = inbox.poll() ?: break
          safely { fromApp(packet) }
        }
        val keys = selector.selectedKeys()
        for (key in keys) safely { ready(key) }
        keys.clear()
        val now = System.currentTimeMillis()
        if (now - lastTick >= TICK_MS) {
          lastTick = now
          safely { tick(now) }
        }
      }
    } finally {
      val now = System.currentTimeMillis()
      tcp.values.toList().forEach { it.reset("NetScan stopped", now) }
      udp.values.toList().forEach { it.close(now) }
      pings.stop()
      try {
        selector.close()
      } catch (_: IOException) {}
    }
  }

  private inline fun safely(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      // One bad packet or connection must not stop the rest.
      Log.w(TAG, "Forwarding error", e)
    }
  }

  private fun ready(key: SelectionKey) {
    if (!key.isValid) return
    when (val session = key.attachment()) {
      is TcpSession -> {
        if (key.isConnectable) session.connected()
        if (key.isValid && key.isReadable) session.readRemote()
        if (key.isValid && key.isWritable) session.writeRemote()
      }
      is UdpSession -> if (key.isReadable) session.readRemote()
    }
  }

  private fun tick(now: Long) {
    val generation = BlockStore.generation
    if (generation != checkedGeneration) {
      checkedGeneration = generation
      recheck(now)
    }
    tcp.values.toList().forEach { it.tick(now) }
    udp.values.toList().forEach { if (now - it.lastActive > it.idleLimit) it.close(now) }
    pings.tick(now)
  }

  private fun fromApp(bytes: ByteArray) {
    val packet = IpPacket.parse(bytes, bytes.size) ?: return
    if (packet.protocol == IpPacket.PROTO_ICMP || packet.protocol == IpPacket.PROTO_ICMPV6) {
      pings.fromApp(packet)
      return
    }
    val key = "${packet.protocol}|${IpPacket.addressText(packet.src)}|${packet.srcPort}|" +
      "${IpPacket.addressText(packet.dst)}|${packet.dstPort}"
    when (packet.protocol) {
      IpPacket.PROTO_TCP -> {
        val session = tcp[key]
        val syn = packet.has(IpPacket.SYN) && !packet.has(IpPacket.ACK)
        when {
          session != null && syn && session.synAgain(packet) -> {}
          session != null && !syn -> session.fromApp(packet)
          syn -> {
            session?.reset("Replaced", System.currentTimeMillis())
            openTcp(key, packet)
          }
          !packet.has(IpPacket.RST) -> host.write(resetFor(packet)) // a connection from before NetScan started
        }
      }
      IpPacket.PROTO_UDP -> (udp[key] ?: openUdp(key, packet))?.fromApp(packet)
    }
  }

  /** Common to both protocols: who is connecting, and may it? */
  private fun begin(packet: IpPacket, protocol: Int): Pair<ConnectionLog.Flow, BlockPolicy.Decision?> {
    val now = System.currentTimeMillis()
    val src = InetSocketAddress(InetAddress.getByAddress(packet.src), packet.srcPort)
    val dst = InetSocketAddress(InetAddress.getByAddress(packet.dst), packet.dstPort)
    val uid = host.ownerUid(protocol, src, dst)
    val ip = IpPacket.addressText(packet.dst)
    val flow = ConnectionLog.open(now, uid, if (protocol == IpPacket.PROTO_TCP) "tcp" else "udp", ip, packet.dstPort)
    val lookup = HostNames.lookedUp(uid, ip)
    if (lookup != null) ConnectionLog.update(flow) { it.lookup = lookup }
    HostNames.ptr(ip)?.let { name -> ConnectionLog.update(flow) { it.ptr = name } }
    HostNames.reverseLookup(ip, packet.dst) { name -> ConnectionLog.setPtr(ip, name) }
    return flow to decide(flow, now)
  }

  /**
   * Whether [flow] may go on, by its address and names. A name only known
   * from a lookup can't block a connection (many sites share an address),
   * except QUIC: its server name is hidden, so QUIC to an address looked up
   * for a blocked name is refused and the app retries over TCP, where the
   * real name is checked.
   */
  private fun decide(flow: ConnectionLog.Flow, now: Long): BlockPolicy.Decision? {
    val policy = BlockStore.policy
    if (!policy.isActive(now)) return null
    val packages = host.packagesOf(flow.uid)
    val decision =
      policy.decideConnection(flow.ip, listOfNotNull(flow.sni), listOfNotNull(flow.lookup), flow.uid, packages, now)
    val lookup = flow.lookup
    if (decision == null && flow.protocol == "udp" && flow.port == QUIC_PORT && lookup != null) {
      val byName = policy.decide(lookup, flow.uid, packages, now)
      if (byName?.block == true) return BlockPolicy.Decision(true, byName.reason)
    }
    return decision
  }

  /** After a change of settings: ends open connections that are now blocked. */
  private fun recheck(now: Long) {
    for (session in tcp.values.toList()) {
      val decision = decide(session.flow, now)
      if (decision?.block == true) {
        ConnectionLog.update(session.flow) { it.blocked = decision.reason }
        session.reset(null, now)
      }
    }
    for (session in udp.values.toList()) {
      val decision = decide(session.flow, now)
      if (decision?.block == true) {
        ConnectionLog.update(session.flow) { it.blocked = decision.reason }
        session.close(now)
      }
    }
  }

  private fun openTcp(key: String, packet: IpPacket) {
    val target = host.redirect(InetAddress.getByAddress(packet.dst), packet.dstPort)
    if (target == null) {
      host.write(resetFor(packet)) // not a real connection: not recorded
      return
    }
    val (flow, decision) = begin(packet, IpPacket.PROTO_TCP)
    val now = System.currentTimeMillis()
    if (decision?.block == true) {
      ConnectionLog.update(flow) { it.blocked = decision.reason }
      ConnectionLog.close(flow, now)
      host.write(resetFor(packet))
      return
    }
    val channel = SocketChannel.open()
    try {
      host.protect(channel.socket())
      channel.configureBlocking(false)
      channel.connect(target)
    } catch (e: Exception) {
      channel.close()
      ConnectionLog.close(flow, now, "Could not connect: ${e.message}")
      host.write(resetFor(packet))
      return
    }
    val session = TcpSession(key, packet, channel, flow, now)
    session.selectionKey = channel.register(selector, SelectionKey.OP_CONNECT, session)
    tcp[key] = session
  }

  private fun openUdp(key: String, packet: IpPacket): UdpSession? {
    val target = host.redirect(InetAddress.getByAddress(packet.dst), packet.dstPort) ?: return null
    val (flow, decision) = begin(packet, IpPacket.PROTO_UDP)
    val now = System.currentTimeMillis()
    if (decision?.block == true) {
      ConnectionLog.update(flow) { it.blocked = decision.reason }
      ConnectionLog.close(flow, now)
      return null // dropped; later datagrams open (and log) a new attempt
    }
    val channel = DatagramChannel.open()
    try {
      host.protect(channel.socket())
      channel.configureBlocking(false)
      channel.connect(target)
    } catch (e: Exception) {
      channel.close()
      ConnectionLog.close(flow, now, "Could not send: ${e.message}")
      return null
    }
    val session = UdpSession(key, packet, channel, flow, now)
    channel.register(selector, SelectionKey.OP_READ, session)
    udp[key] = session
    return session
  }

  /** A reset for a TCP packet NetScan won't carry, so the app gives up at once. */
  private fun resetFor(packet: IpPacket): ByteArray {
    val length = packet.payloadLength +
      (if (packet.has(IpPacket.SYN)) 1 else 0) + (if (packet.has(IpPacket.FIN)) 1 else 0)
    return if (packet.has(IpPacket.ACK)) {
      IpPacket.buildTcp(packet.dst, packet.src, packet.dstPort, packet.srcPort, packet.ack, 0, IpPacket.RST, 0)
    } else {
      IpPacket.buildTcp(
        packet.dst, packet.src, packet.dstPort, packet.srcPort,
        0, packet.seq + length, IpPacket.RST or IpPacket.ACK, 0,
      )
    }
  }

  private inner class UdpSession(
    private val key: String,
    first: IpPacket,
    private val channel: DatagramChannel,
    val flow: ConnectionLog.Flow,
    now: Long,
  ) {
    private val appAddress = first.src
    private val appPort = first.srcPort
    private val remoteAddress = first.dst
    private val remotePort = first.dstPort
    var lastActive = now
    /** DNS answers come at once; other UDP (QUIC, calls) can idle longer. */
    val idleLimit = if (remotePort == 53) 20_000L else UDP_IDLE_MS

    fun fromApp(packet: IpPacket) {
      val count = packet.payloadLength
      if (count < 0) return
      try {
        channel.write(ByteBuffer.wrap(packet.buffer, packet.payloadStart, count))
      } catch (_: IOException) {
        return
      }
      lastActive = System.currentTimeMillis()
      ConnectionLog.update(flow) { it.bytesOut += count }
    }

    fun readRemote() {
      while (true) {
        readBuffer.clear()
        val count =
          try {
            channel.read(readBuffer)
          } catch (_: IOException) {
            -1
          }
        if (count <= 0) return
        lastActive = System.currentTimeMillis()
        ConnectionLog.update(flow) { it.bytesIn += count }
        host.write(IpPacket.buildUdp(remoteAddress, appAddress, remotePort, appPort, readBuffer.array(), 0, count))
      }
    }

    fun close(now: Long) {
      udp.remove(key)
      try {
        channel.close()
      } catch (_: IOException) {}
      ConnectionLog.close(flow, now)
    }
  }

  /**
   * One TCP connection. Toward the app NetScan acts as the server: it
   * answers the SYN once its own socket has connected, acknowledges what
   * the app sends (as fast as the socket takes it), and sends what the
   * server sends back, resending what the app hasn't acknowledged.
   * Sequence numbers are compared with wrap-around (a - b < 0).
   */
  private inner class TcpSession(
    private val key: String,
    syn: IpPacket,
    private val channel: SocketChannel,
    val flow: ConnectionLog.Flow,
    now: Long,
  ) {
    var selectionKey: SelectionKey? = null
    private val appAddress = syn.src
    private val appPort = syn.srcPort
    private val remoteAddress = syn.dst
    private val remotePort = syn.dstPort
    private val mss = minOf(syn.mssOption() ?: 536, MTU - (if (syn.version == 4) 40 else 60))

    /** Next byte expected from the app. */
    private var appNext = syn.seq + 1
    private val syn0 = syn.seq + 1
    private val ourStart = Random.nextInt()
    /** Oldest byte (or SYN/FIN) sent to the app and not yet acknowledged. */
    private var ourUnacked = ourStart
    /** Next sequence number to send to the app. */
    private var ourNext = ourStart
    private var appWindow = syn.window

    /** Sent to the app, not yet acknowledged: the bytes from [ourUnacked] on. */
    private val unsent = ByteArray(MAX_IN_FLIGHT)
    private var inFlight = 0
    /** From the app, not yet written to the socket. */
    private val pending = ByteArray(MAX_PENDING)
    private var pendingCount = 0

    var established = false
    private var synAcked = false
    private var appFinished = false
    private var remoteFinished = false
    private var finSent = false
    private var outputShut = false
    private var closed = false

    /** Holding the first bytes until the server name is known (so it can be blocked). */
    private var naming = true
    private val started = now
    private var lastActive = now
    private var lastProgress = now
    private var retries = 0

    /** True if [packet] is a resend of this connection's SYN (answered again once connected). */
    fun synAgain(packet: IpPacket): Boolean {
      if (packet.seq + 1 != syn0) return false
      if (established && !synAcked) sendSynAck()
      return true
    }

    fun connected() {
      try {
        if (!channel.finishConnect()) return
      } catch (e: IOException) {
        reset("Could not connect: ${e.message}", System.currentTimeMillis())
        return
      }
      established = true
      sendSynAck()
      interest()
    }

    private fun sendSynAck() {
      host.write(
        IpPacket.buildTcp(
          remoteAddress, appAddress, remotePort, appPort,
          ourStart, appNext, IpPacket.SYN or IpPacket.ACK, window(), mss = mss,
        ),
      )
      ourNext = ourStart + 1
      lastProgress = System.currentTimeMillis()
    }

    fun fromApp(packet: IpPacket) {
      if (closed) return
      if (packet.has(IpPacket.RST)) {
        close(null)
        return
      }
      if (!established) return // still connecting; the app will resend
      lastActive = System.currentTimeMillis()
      if (packet.has(IpPacket.ACK)) acknowledged(packet.ack, packet.window)

      var seq = packet.seq
      var start = packet.payloadStart
      var count = packet.payloadLength
      if (count > 0 || packet.has(IpPacket.FIN)) {
        // Skip what was already taken (a resend), drop what's ahead of a gap.
        val skip = appNext - seq
        if (skip > 0) {
          seq += skip
          start += skip
          count -= skip
        }
        if (seq != appNext) {
          ack()
          return
        }
        if (count > 0) {
          val take = minOf(count, MAX_PENDING - pendingCount)
          if (take > 0) {
            System.arraycopy(packet.buffer, start, pending, pendingCount, take)
            pendingCount += take
            appNext += take
            val sent = take.toLong()
            ConnectionLog.update(flow) { it.bytesOut += sent }
            if (naming) findName()
          }
          if (take < count) {
            ack()
            interest()
            return // the rest comes again
          }
        }
        if (packet.has(IpPacket.FIN) && !appFinished) {
          appFinished = true
          appNext += 1
        }
        ack()
        interest()
        if (!naming) writeRemote()
      }
      closeIfDone()
    }

    /** Looks for the SNI or Host in the first bytes; blocks if a rule says so. */
    private fun findName() {
      when (val result = ServerName.find(pending, pendingCount)) {
        is ServerName.Result.NeedMore -> if (pendingCount < MAX_PENDING) return
        is ServerName.Result.Found -> {
          ConnectionLog.update(flow) { it.sni = result.name }
          val now = System.currentTimeMillis()
          val policy = BlockStore.policy
          if (policy.isActive(now)) {
            val decision =
              policy.decideConnection(
                flow.ip, listOf(result.name), listOfNotNull(flow.lookup),
                flow.uid, host.packagesOf(flow.uid), now,
              )
            if (decision?.block == true) {
              ConnectionLog.update(flow) { it.blocked = decision.reason }
              host.sawName(flow.uid, result.name, blocked = true)
              reset(null, now)
              return
            }
          }
          host.sawName(flow.uid, result.name, blocked = false)
        }
        is ServerName.Result.None -> {}
      }
      naming = false
    }

    private fun acknowledged(ack: Int, window: Int) {
      appWindow = window
      val progress = ack - ourUnacked
      if (progress > 0 && ack - ourNext <= 0) {
        var count = progress
        if (!synAcked) {
          synAcked = true
          count -= 1
        }
        val data = minOf(count, inFlight)
        if (data > 0) {
          System.arraycopy(unsent, data, unsent, 0, inFlight - data)
          inFlight -= data
        }
        ourUnacked = ack
        lastProgress = System.currentTimeMillis()
        retries = 0
      }
      interest()
      closeIfDone()
    }

    fun readRemote() {
      if (closed) return
      val room = minOf(appWindow, MAX_IN_FLIGHT) - inFlight
      if (room <= 0) {
        interest()
        return
      }
      readBuffer.clear()
      readBuffer.limit(minOf(room, readBuffer.capacity()))
      val count =
        try {
          channel.read(readBuffer)
        } catch (e: IOException) {
          reset("Reset by the server", System.currentTimeMillis())
          return
        }
      if (count < 0) {
        remoteFinished = true
        if (!finSent) {
          sendFin()
        }
        interest()
        closeIfDone()
        return
      }
      if (count == 0) return
      lastActive = System.currentTimeMillis()
      if (inFlight == 0) lastProgress = lastActive
      System.arraycopy(readBuffer.array(), 0, unsent, inFlight, count)
      sendData(inFlight, count)
      inFlight += count
      ourNext += count
      val received = count.toLong()
      ConnectionLog.update(flow) { it.bytesIn += received }
      interest()
    }

    /** Sends unsent[from until from+count] to the app, in segments. */
    private fun sendData(from: Int, count: Int) {
      var offset = 0
      while (offset < count) {
        val size = minOf(mss, count - offset)
        host.write(
          IpPacket.buildTcp(
            remoteAddress, appAddress, remotePort, appPort,
            ourUnacked + (if (synAcked) 0 else 1) + from + offset, appNext,
            IpPacket.ACK or IpPacket.PSH, window(), unsent, from + offset, size,
          ),
        )
        offset += size
      }
    }

    private fun sendFin() {
      finSent = true
      host.write(
        IpPacket.buildTcp(
          remoteAddress, appAddress, remotePort, appPort,
          ourNext, appNext, IpPacket.FIN or IpPacket.ACK, window(),
        ),
      )
      ourNext += 1
    }

    fun writeRemote() {
      if (closed || naming) return
      if (pendingCount > 0) {
        val written =
          try {
            channel.write(ByteBuffer.wrap(pending, 0, pendingCount))
          } catch (e: IOException) {
            reset("Reset by the server", System.currentTimeMillis())
            return
          }
        if (written > 0) {
          val wasFull = window() < mss
          System.arraycopy(pending, written, pending, 0, pendingCount - written)
          pendingCount -= written
          if (wasFull) ack() // tell the app there's room again
        }
      }
      if (pendingCount == 0 && appFinished && !outputShut) {
        outputShut = true
        try {
          channel.shutdownOutput()
        } catch (_: IOException) {}
      }
      interest()
      closeIfDone()
    }

    private fun ack() {
      host.write(
        IpPacket.buildTcp(
          remoteAddress, appAddress, remotePort, appPort,
          ourNext, appNext, IpPacket.ACK, window(),
        ),
      )
    }

    private fun window() = MAX_PENDING - pendingCount

    /** What to wait for on the socket. */
    private fun interest() {
      val key = selectionKey ?: return
      if (!key.isValid || !established) return
      var ops = 0
      if (!remoteFinished && inFlight < minOf(appWindow, MAX_IN_FLIGHT)) ops = ops or SelectionKey.OP_READ
      if (!naming && pendingCount > 0) ops = ops or SelectionKey.OP_WRITE
      key.interestOps(ops)
    }

    fun tick(now: Long) {
      if (closed) return
      if (!established) {
        if (now - started > CONNECT_TIMEOUT_MS) reset("Timed out connecting", now)
        return
      }
      if (now - lastActive > TCP_IDLE_MS) {
        reset("Idle too long", now)
        return
      }
      val waiting = ourNext - ourUnacked
      if (waiting > 0 && now - lastProgress > RESEND_MS shl minOf(retries, 6)) {
        if (++retries > MAX_RETRIES) {
          reset("The app stopped answering", now)
          return
        }
        lastProgress = now
        resend()
      }
    }

    private fun resend() {
      if (!synAcked) {
        sendSynAck()
        return
      }
      if (inFlight > 0) {
        // Only what fits in the app's window.
        sendData(0, minOf(inFlight, maxOf(appWindow, mss)))
      } else if (finSent) {
        host.write(
          IpPacket.buildTcp(
            remoteAddress, appAddress, remotePort, appPort,
            ourNext - 1, appNext, IpPacket.FIN or IpPacket.ACK, window(),
          ),
        )
      }
    }

    private fun closeIfDone() {
      if (appFinished && remoteFinished && finSent && ourNext == ourUnacked && pendingCount == 0) close(null)
    }

    /** Ends the connection both ways: a reset to the app, the socket closed. */
    fun reset(error: String?, now: Long) {
      if (closed) return
      host.write(
        IpPacket.buildTcp(
          remoteAddress, appAddress, remotePort, appPort,
          ourNext, appNext, IpPacket.RST or IpPacket.ACK, 0,
        ),
      )
      close(error, now)
    }

    private fun close(error: String?, now: Long = System.currentTimeMillis()) {
      if (closed) return
      closed = true
      tcp.remove(key)
      selectionKey?.cancel()
      try {
        channel.close()
      } catch (_: IOException) {}
      ConnectionLog.close(flow, now, error)
    }
  }

  companion object {
    private const val TAG = "NetScanForwarder"
    const val MTU = 1500
    private const val TICK_MS = 250L
    private const val QUIC_PORT = 443
    private const val MAX_IN_FLIGHT = 256 * 1024
    private const val MAX_PENDING = 65_535
    private const val RESEND_MS = 400L
    private const val MAX_RETRIES = 8
    private const val CONNECT_TIMEOUT_MS = 20_000L
    private const val TCP_IDLE_MS = 60 * 60 * 1000L
    private const val UDP_IDLE_MS = 2 * 60 * 1000L
  }
}
