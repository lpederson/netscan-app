package com.netscan.vpn

import java.net.InetAddress

/**
 * The parts of an IPv4/UDP packet read from the VPN interface that the DNS
 * monitor needs. Only IPv4 is handled: the VPN gives itself an IPv4 DNS
 * address, so every lookup the system resolver sends to it is IPv4.
 */
class UdpPacket(
  val srcAddress: ByteArray,
  val dstAddress: ByteArray,
  val srcPort: Int,
  val dstPort: Int,
  val payload: ByteArray,
) {
  val srcInet: InetAddress get() = InetAddress.getByAddress(srcAddress)
  val dstInet: InetAddress get() = InetAddress.getByAddress(dstAddress)

  companion object {
    private const val PROTOCOL_UDP = 17

    /** Null for anything that is not a whole, unfragmented IPv4 UDP packet. */
    fun parse(buffer: ByteArray, length: Int): UdpPacket? {
      if (length < 20) return null
      val version = (buffer[0].toInt() ushr 4) and 0xF
      if (version != 4) return null
      val headerLength = (buffer[0].toInt() and 0xF) * 4
      if (headerLength < 20 || length < headerLength + 8) return null
      if ((buffer[9].toInt() and 0xFF) != PROTOCOL_UDP) return null
      // A fragment (more-fragments flag or an offset) can't be read alone.
      val fragment = u16(buffer, 6)
      if ((fragment and 0x2000) != 0 || (fragment and 0x1FFF) != 0) return null
      val totalLength = minOf(u16(buffer, 2), length)
      val udpLength = u16(buffer, headerLength + 4)
      val payloadLength = minOf(udpLength - 8, totalLength - headerLength - 8)
      if (payloadLength < 0) return null
      val payloadStart = headerLength + 8
      return UdpPacket(
        srcAddress = buffer.copyOfRange(12, 16),
        dstAddress = buffer.copyOfRange(16, 20),
        srcPort = u16(buffer, headerLength),
        dstPort = u16(buffer, headerLength + 2),
        payload = buffer.copyOfRange(payloadStart, payloadStart + payloadLength),
      )
    }

    /**
     * The reply to [query]: addresses and ports swapped, [payload] as the
     * data. The UDP checksum is left at 0, which IPv4 allows.
     */
    fun buildReply(query: UdpPacket, payload: ByteArray): ByteArray {
      val total = 20 + 8 + payload.size
      val out = ByteArray(total)
      out[0] = 0x45 // IPv4, 20-byte header
      put16(out, 2, total)
      put16(out, 6, 0x4000) // don't fragment
      out[8] = 64 // TTL
      out[9] = PROTOCOL_UDP.toByte()
      query.dstAddress.copyInto(out, 12)
      query.srcAddress.copyInto(out, 16)
      put16(out, 10, ipChecksum(out, 0, 20))
      put16(out, 20, query.dstPort)
      put16(out, 22, query.srcPort)
      put16(out, 24, 8 + payload.size)
      payload.copyInto(out, 28)
      return out
    }

    fun ipChecksum(data: ByteArray, offset: Int, length: Int): Int {
      var sum = 0L
      var i = offset
      while (i < offset + length - 1) {
        sum += u16(data, i)
        i += 2
      }
      if (length % 2 == 1) sum += (data[offset + length - 1].toInt() and 0xFF) shl 8
      while (sum ushr 16 != 0L) sum = (sum and 0xFFFF) + (sum ushr 16)
      return sum.inv().toInt() and 0xFFFF
    }

    internal fun u16(data: ByteArray, offset: Int): Int =
      ((data[offset].toInt() and 0xFF) shl 8) or (data[offset + 1].toInt() and 0xFF)

    private fun put16(data: ByteArray, offset: Int, value: Int) {
      data[offset] = (value ushr 8).toByte()
      data[offset + 1] = value.toByte()
    }
  }
}
