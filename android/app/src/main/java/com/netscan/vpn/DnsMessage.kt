package com.netscan.vpn

import java.net.InetAddress

/** What the monitor records from a DNS query and its answer. */
data class DnsQuestion(val name: String, val type: Int)

data class DnsAnswer(
  val rcode: Int,
  /** A and AAAA records, as text. */
  val addresses: List<String>,
  /** Names the queried name is an alias for (CNAME records), in order. */
  val cnames: List<String>,
)

object DnsMessage {
  const val TYPE_A = 1
  const val TYPE_CNAME = 5
  const val TYPE_AAAA = 28

  /** The first question of a DNS query, or null if it can't be read. */
  fun parseQuestion(message: ByteArray): DnsQuestion? {
    if (message.size < 12) return null
    // Only queries (QR bit clear) with at least one question.
    if ((message[2].toInt() and 0x80) != 0) return null
    if (UdpPacket.u16(message, 4) < 1) return null
    val name = readName(message, 12) ?: return null
    if (name.end + 4 > message.size) return null
    return DnsQuestion(name.text.lowercase(), UdpPacket.u16(message, name.end))
  }

  /** The response code and the address and alias records of a response. */
  fun parseAnswer(message: ByteArray): DnsAnswer? {
    if (message.size < 12) return null
    val rcode = message[3].toInt() and 0xF
    val questions = UdpPacket.u16(message, 4)
    val answers = UdpPacket.u16(message, 6)
    var offset = 12
    repeat(questions) {
      val name = readName(message, offset) ?: return null
      offset = name.end + 4
    }
    val addresses = mutableListOf<String>()
    val cnames = mutableListOf<String>()
    repeat(answers) {
      val name = readName(message, offset) ?: return DnsAnswer(rcode, addresses, cnames)
      offset = name.end
      if (offset + 10 > message.size) return DnsAnswer(rcode, addresses, cnames)
      val type = UdpPacket.u16(message, offset)
      val dataLength = UdpPacket.u16(message, offset + 8)
      val dataStart = offset + 10
      if (dataStart + dataLength > message.size) return DnsAnswer(rcode, addresses, cnames)
      when (type) {
        TYPE_A, TYPE_AAAA ->
          if (dataLength == 4 || dataLength == 16) {
            val bytes = message.copyOfRange(dataStart, dataStart + dataLength)
            addresses += InetAddress.getByAddress(bytes).hostAddress ?: ""
          }
        TYPE_CNAME -> readName(message, dataStart)?.let { cnames += it.text.lowercase() }
      }
      offset = dataStart + dataLength
    }
    return DnsAnswer(rcode, addresses, cnames)
  }

  fun typeName(type: Int): String =
    when (type) {
      TYPE_A -> "A"
      TYPE_CNAME -> "CNAME"
      12 -> "PTR"
      15 -> "MX"
      16 -> "TXT"
      TYPE_AAAA -> "AAAA"
      33 -> "SRV"
      64 -> "SVCB"
      65 -> "HTTPS"
      else -> type.toString()
    }

  private class Name(val text: String, val end: Int)

  /**
   * Reads a possibly compressed name at [start]. [Name.end] is where the
   * data after the name begins (after the first pointer, if there is one).
   */
  private fun readName(message: ByteArray, start: Int): Name? {
    val labels = mutableListOf<String>()
    var offset = start
    var end = -1
    var jumps = 0
    while (true) {
      if (offset >= message.size) return null
      val length = message[offset].toInt() and 0xFF
      when {
        length == 0 -> {
          if (end < 0) end = offset + 1
          return Name(labels.joinToString("."), end)
        }
        (length and 0xC0) == 0xC0 -> {
          if (offset + 1 >= message.size || ++jumps > 16) return null
          if (end < 0) end = offset + 2
          offset = ((length and 0x3F) shl 8) or (message[offset + 1].toInt() and 0xFF)
        }
        (length and 0xC0) != 0 -> return null
        else -> {
          if (offset + 1 + length > message.size) return null
          labels += String(message, offset + 1, length, Charsets.US_ASCII)
          offset += 1 + length
        }
      }
    }
  }
}
