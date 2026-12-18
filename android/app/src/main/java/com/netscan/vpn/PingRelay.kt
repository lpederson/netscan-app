package com.netscan.vpn

import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd
import java.io.FileDescriptor
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Carries pings (ICMP echo) when NetScan captures all traffic. Android lets
 * any app send pings through a "ping socket" (no root needed), so each echo
 * request from an app is sent again from NetScan, and the reply is passed
 * back as if it came straight from the server. A run of pings to one
 * address is recorded as one connection.
 */
class PingRelay(private val host: Forwarder.Host) {
  private class Run(val flow: ConnectionLog.Flow, @Volatile var lastActive: Long)

  private val runs = ConcurrentHashMap<String, Run>()
  /** One thread per ping in flight, up to a few. */
  private val workers =
    ThreadPoolExecutor(0, 8, 30, TimeUnit.SECONDS, SynchronousQueue(), ThreadPoolExecutor.DiscardPolicy())

  fun fromApp(packet: IpPacket) {
    if (!packet.isEchoRequest) return // other ICMP (errors, discovery): not carried
    val now = System.currentTimeMillis()
    val ip = IpPacket.addressText(packet.dst)
    val key = "${IpPacket.addressText(packet.src)}|$ip|${packet.echoId}"
    val run =
      runs[key]?.takeIf { it.flow.end == 0L }
        ?: Run(open(packet, ip, now), now).also { runs[key] = it }
    run.lastActive = now
    if (run.flow.blocked != null) return
    val message = packet.buffer.copyOfRange(packet.transportStart, packet.length)
    ConnectionLog.update(run.flow) { it.bytesOut += (message.size - 8).toLong() }
    workers.execute { echo(packet.src, packet.dst, message, run) }
  }

  private fun open(packet: IpPacket, ip: String, now: Long): ConnectionLog.Flow {
    // Android can't say which app sent a ping.
    val flow = ConnectionLog.open(now, DnsVpnService.UID_UNKNOWN, "icmp", ip, 0)
    HostNames.lookedUp(DnsVpnService.UID_UNKNOWN, ip)?.let { name -> ConnectionLog.update(flow) { it.lookup = name } }
    HostNames.ptr(ip)?.let { name -> ConnectionLog.update(flow) { it.ptr = name } }
    HostNames.reverseLookup(ip, packet.dst) { name -> ConnectionLog.setPtr(ip, name) }
    val policy = BlockStore.policy
    if (policy.isActive(now)) {
      val decision = policy.decideConnection(ip, emptyList(), emptyList(), DnsVpnService.UID_UNKNOWN, emptyList(), now)
      if (decision?.block == true) {
        ConnectionLog.update(flow) { it.blocked = decision.reason }
        ConnectionLog.close(flow, now)
      }
    }
    return flow
  }

  private fun echo(app: ByteArray, server: ByteArray, request: ByteArray, run: Run) {
    val v4 = server.size == 4
    var fd: FileDescriptor? = null
    try {
      fd =
        Os.socket(
          if (v4) OsConstants.AF_INET else OsConstants.AF_INET6,
          OsConstants.SOCK_DGRAM,
          if (v4) OsConstants.IPPROTO_ICMP else OsConstants.IPPROTO_ICMPV6,
        )
      host.protect(fd)
      // The kernel sets its own id (and the checksum); the app's is put back below.
      Os.sendto(fd, request, 0, request.size, 0, InetAddress.getByAddress(server), 0)
      val poll = arrayOf(StructPollfd().apply { this.fd = fd; events = OsConstants.POLLIN.toShort() })
      if (Os.poll(poll, TIMEOUT_MS) <= 0) return
      val reply = ByteArray(65_535)
      val count = Os.recvfrom(fd, reply, 0, reply.size, 0, null)
      if (count < 8) return
      write(server, app, reply, count, request)
      run.lastActive = System.currentTimeMillis()
      ConnectionLog.update(run.flow) { it.bytesIn += (count - 8).toLong() }
    } catch (_: Exception) {
      // Unreachable, or ping sockets not allowed: the app sees a timeout.
    } finally {
      try {
        fd?.let { Os.close(it) }
      } catch (_: Exception) {}
    }
  }

  /** The reply, with the app's own echo id, as a packet to the app. */
  private fun write(server: ByteArray, app: ByteArray, reply: ByteArray, count: Int, request: ByteArray) {
    reply[4] = request[4]
    reply[5] = request[5]
    host.write(IpPacket.buildIcmp(server, app, reply, 0, count))
  }

  /** Closes runs of pings that stopped. */
  fun tick(now: Long) {
    for ((key, run) in runs) {
      if (now - run.lastActive > IDLE_MS) {
        runs.remove(key)
        ConnectionLog.close(run.flow, run.lastActive)
      }
    }
  }

  fun stop() {
    workers.shutdownNow()
    val now = System.currentTimeMillis()
    runs.values.forEach { ConnectionLog.close(it.flow, now) }
    runs.clear()
  }

  companion object {
    private const val TIMEOUT_MS = 3000
    private const val IDLE_MS = 10_000L

    /** For tests: the packet an app gets back for [request] (an echo request packet) and [reply] (the kernel's). */
    internal fun replyPacket(request: IpPacket, reply: ByteArray, count: Int): ByteArray {
      val message = request.buffer.copyOfRange(request.transportStart, request.length)
      reply[4] = message[4]
      reply[5] = message[5]
      return IpPacket.buildIcmp(request.dst, request.src, reply, 0, count)
    }
  }
}
