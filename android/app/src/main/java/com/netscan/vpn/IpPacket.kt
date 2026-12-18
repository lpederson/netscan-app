package com.netscan.vpn

import java.net.InetAddress

/**
 * An IPv4 or IPv6 packet read from the VPN interface, as far as connection
 * capture needs it: addresses, protocol, ports and (for TCP) the header.
 * Fields point into [buffer]; nothing is copied until a payload is needed.
 */
class IpPacket private constructor(
  val buffer: ByteArray,
  val length: Int,
  val version: Int,
  val protocol: Int,
  val src: ByteArray,
  val dst: ByteArray,
  /** Where the TCP/UDP header starts. */
  val transportStart: Int,
) {
  val srcPort: Int get() = u16(buffer, transportStart)
  val dstPort: Int get() = u16(buffer, transportStart + 2)

  // TCP
  val seq: Int get() = i32(buffer, transportStart + 4)
  val ack: Int get() = i32(buffer, transportStart + 8)
  val tcpFlags: Int get() = buffer[transportStart + 13].toInt() and 0x3F
  val window: Int get() = u16(buffer, transportStart + 14)
  private val tcpHeaderLength: Int get() = ((buffer[transportStart + 12].toInt() ushr 4) and 0xF) * 4

  /** Where the TCP or UDP payload starts, and how long it is. */
  val payloadStart: Int
    get() = transportStart + if (protocol == PROTO_TCP) tcpHeaderLength else 8
  val payloadLength: Int
    get() =
      if (protocol == PROTO_TCP) {
        length - payloadStart
      } else {
        minOf(u16(buffer, transportStart + 4) - 8, length - payloadStart)
      }

  fun has(flag: Int) = (tcpFlags and flag) != 0

  // ICMP (v4 or v6)
  val icmpType: Int get() = buffer[transportStart].toInt() and 0xFF
  val icmpCode: Int get() = buffer[transportStart + 1].toInt() and 0xFF
  val echoId: Int get() = u16(buffer, transportStart + 4)
  val echoSeq: Int get() = u16(buffer, transportStart + 6)
  /** The ICMP message: header and data. */
  val icmpLength: Int get() = length - transportStart

  /** An echo request ("ping"). */
  val isEchoRequest: Boolean
    get() =
      (protocol == PROTO_ICMP && icmpType == 8 && icmpCode == 0) ||
        (protocol == PROTO_ICMPV6 && icmpType == 128 && icmpCode == 0)

  /** The maximum segment size the sender offered in its SYN, or null. */
  fun mssOption(): Int? {
    var i = transportStart + 20
    val end = transportStart + tcpHeaderLength
    while (i < end) {
      when (val kind = buffer[i].toInt() and 0xFF) {
        0 -> return null
        1 -> i++
        else -> {
          if (i + 1 >= end) return null
          val size = buffer[i + 1].toInt() and 0xFF
          if (size < 2) return null
          if (kind == 2 && size == 4 && i + 3 < end) return u16(buffer, i + 2)
          i += size
        }
      }
    }
    return null
  }

  companion object {
    const val PROTO_TCP = 6
    const val PROTO_UDP = 17
    const val PROTO_ICMP = 1
    const val PROTO_ICMPV6 = 58

    const val FIN = 0x01
    const val SYN = 0x02
    const val RST = 0x04
    const val PSH = 0x08
    const val ACK = 0x10

    /** Null for anything but a whole TCP or UDP packet (fragments included). */
    fun parse(buffer: ByteArray, length: Int): IpPacket? {
      if (length < 20) return null
      return when ((buffer[0].toInt() ushr 4) and 0xF) {
        4 -> parse4(buffer, length)
        6 -> parse6(buffer, length)
        else -> null
      }
    }

    private fun parse4(buffer: ByteArray, length: Int): IpPacket? {
      val headerLength = (buffer[0].toInt() and 0xF) * 4
      val total = minOf(u16(buffer, 2), length)
      if (headerLength < 20 || total < headerLength + 8) return null
      val fragment = u16(buffer, 6)
      if ((fragment and 0x2000) != 0 || (fragment and 0x1FFF) != 0) return null
      val protocol = buffer[9].toInt() and 0xFF
      return build(buffer, total, 4, protocol, buffer.copyOfRange(12, 16), buffer.copyOfRange(16, 20), headerLength)
    }

    private fun parse6(buffer: ByteArray, length: Int): IpPacket? {
      if (length < 48) return null
      val total = minOf(40 + u16(buffer, 4), length)
      // Extension headers are rare from apps; those packets are skipped.
      val protocol = buffer[6].toInt() and 0xFF
      return build(buffer, total, 6, protocol, buffer.copyOfRange(8, 24), buffer.copyOfRange(24, 40), 40)
    }

    private fun build(
      buffer: ByteArray,
      total: Int,
      version: Int,
      protocol: Int,
      src: ByteArray,
      dst: ByteArray,
      start: Int,
    ): IpPacket? {
      when (protocol) {
        PROTO_TCP -> {
          if (total < start + 20) return null
          val header = ((buffer[start + 12].toInt() ushr 4) and 0xF) * 4
          if (header < 20 || total < start + header) return null
        }
        PROTO_UDP -> if (total < start + 8 || u16(buffer, start + 4) < 8) return null
        PROTO_ICMP, PROTO_ICMPV6 -> if (total < start + 8) return null
        else -> return null
      }
      return IpPacket(buffer, total, version, protocol, src, dst, start)
    }

    /**
     * A TCP segment from [src] to [dst] (both 4 or both 16 bytes), with
     * [mss] as an option if given (for a SYN).
     */
    fun buildTcp(
      src: ByteArray,
      dst: ByteArray,
      srcPort: Int,
      dstPort: Int,
      seq: Int,
      ack: Int,
      flags: Int,
      window: Int,
      data: ByteArray? = null,
      offset: Int = 0,
      count: Int = 0,
      mss: Int? = null,
    ): ByteArray {
      val tcpHeader = if (mss != null) 24 else 20
      val ipHeader = if (src.size == 4) 20 else 40
      val out = ByteArray(ipHeader + tcpHeader + count)
      writeIpHeader(out, src, dst, PROTO_TCP, tcpHeader + count)
      val t = ipHeader
      put16(out, t, srcPort)
      put16(out, t + 2, dstPort)
      put32(out, t + 4, seq)
      put32(out, t + 8, ack)
      out[t + 12] = ((tcpHeader / 4) shl 4).toByte()
      out[t + 13] = flags.toByte()
      put16(out, t + 14, window.coerceIn(0, 0xFFFF))
      if (mss != null) {
        out[t + 20] = 2
        out[t + 21] = 4
        put16(out, t + 22, mss)
      }
      if (count > 0) System.arraycopy(data!!, offset, out, t + tcpHeader, count)
      put16(out, t + 16, transportChecksum(out, src, dst, PROTO_TCP, t, tcpHeader + count))
      return out
    }

    /** A UDP datagram from [src] to [dst]. */
    fun buildUdp(
      src: ByteArray,
      dst: ByteArray,
      srcPort: Int,
      dstPort: Int,
      data: ByteArray,
      offset: Int,
      count: Int,
    ): ByteArray {
      val ipHeader = if (src.size == 4) 20 else 40
      val out = ByteArray(ipHeader + 8 + count)
      writeIpHeader(out, src, dst, PROTO_UDP, 8 + count)
      val t = ipHeader
      put16(out, t, srcPort)
      put16(out, t + 2, dstPort)
      put16(out, t + 4, 8 + count)
      System.arraycopy(data, offset, out, t + 8, count)
      var sum = transportChecksum(out, src, dst, PROTO_UDP, t, 8 + count)
      if (sum == 0) sum = 0xFFFF // 0 means "no checksum" in UDP
      put16(out, t + 6, sum)
      return out
    }

    /**
     * An ICMP (IPv4) or ICMPv6 message from [src] to [dst]: [message] is the
     * ICMP header and data; its checksum is filled in here.
     */
    fun buildIcmp(src: ByteArray, dst: ByteArray, message: ByteArray, offset: Int, count: Int): ByteArray {
      val v4 = src.size == 4
      val ipHeader = if (v4) 20 else 40
      val protocol = if (v4) PROTO_ICMP else PROTO_ICMPV6
      val out = ByteArray(ipHeader + count)
      writeIpHeader(out, src, dst, protocol, count)
      System.arraycopy(message, offset, out, ipHeader, count)
      out[ipHeader + 2] = 0
      out[ipHeader + 3] = 0
      // ICMPv6 sums a pseudo-header too; ICMP for IPv4 only the message.
      val sum =
        if (v4) UdpPacket.ipChecksum(out, ipHeader, count)
        else transportChecksum(out, src, dst, protocol, ipHeader, count)
      put16(out, ipHeader + 2, sum)
      return out
    }

    private fun writeIpHeader(out: ByteArray, src: ByteArray, dst: ByteArray, protocol: Int, payload: Int) {
      if (src.size == 4) {
        out[0] = 0x45
        put16(out, 2, 20 + payload)
        put16(out, 6, 0x4000) // don't fragment
        out[8] = 64
        out[9] = protocol.toByte()
        src.copyInto(out, 12)
        dst.copyInto(out, 16)
        put16(out, 10, UdpPacket.ipChecksum(out, 0, 20))
      } else {
        out[0] = 0x60
        put16(out, 4, payload)
        out[6] = protocol.toByte()
        out[7] = 64
        src.copyInto(out, 8)
        dst.copyInto(out, 24)
      }
    }

    /** The TCP/UDP checksum: over a pseudo-header and the segment. */
    fun transportChecksum(
      packet: ByteArray,
      src: ByteArray,
      dst: ByteArray,
      protocol: Int,
      start: Int,
      count: Int,
    ): Int {
      var sum = 0L
      sum += sumOf(src, 0, src.size)
      sum += sumOf(dst, 0, dst.size)
      sum += protocol.toLong()
      sum += count.toLong()
      sum += sumOf(packet, start, count)
      while (sum ushr 16 != 0L) sum = (sum and 0xFFFF) + (sum ushr 16)
      return sum.inv().toInt() and 0xFFFF
    }

    private fun sumOf(data: ByteArray, offset: Int, count: Int): Long {
      var sum = 0L
      var i = offset
      val end = offset + count
      while (i < end - 1) {
        sum += ((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)
        i += 2
      }
      if (i < end) sum += (data[i].toInt() and 0xFF) shl 8
      return sum
    }

    fun u16(data: ByteArray, offset: Int): Int =
      ((data[offset].toInt() and 0xFF) shl 8) or (data[offset + 1].toInt() and 0xFF)

    fun i32(data: ByteArray, offset: Int): Int =
      (u16(data, offset) shl 16) or u16(data, offset + 2)

    internal fun put16(data: ByteArray, offset: Int, value: Int) {
      data[offset] = (value ushr 8).toByte()
      data[offset + 1] = value.toByte()
    }

    private fun put32(data: ByteArray, offset: Int, value: Int) {
      put16(data, offset, value ushr 16)
      put16(data, offset + 2, value)
    }

    /** "1.2.3.4" or the shortest IPv6 form. */
    fun addressText(address: ByteArray): String =
      InetAddress.getByAddress(address).hostAddress?.substringBefore('%') ?: ""
  }
}
