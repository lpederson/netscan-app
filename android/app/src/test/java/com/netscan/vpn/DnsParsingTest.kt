package com.netscan.vpn

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DnsParsingTest {
  private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

  private fun name(vararg labels: String): ByteArray =
    labels.fold(ByteArray(0)) { acc, l -> acc + byteArrayOf(l.length.toByte()) + l.toByteArray() } +
      byteArrayOf(0)

  /** A query for example.com, type A. */
  private val query =
    bytes(0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0) + name("Example", "com") + bytes(0, 1, 0, 1)

  private fun ipv4Udp(payload: ByteArray, srcPort: Int = 40000, dstPort: Int = 53): ByteArray {
    val total = 28 + payload.size
    val header =
      bytes(
        0x45, 0, total ushr 8, total and 0xFF, 0, 0, 0x40, 0, 64, 17, 0, 0,
        10, 111, 222, 1, 10, 111, 222, 2,
        srcPort ushr 8, srcPort and 0xFF, dstPort ushr 8, dstPort and 0xFF,
        (8 + payload.size) ushr 8, (8 + payload.size) and 0xFF, 0, 0,
      )
    return header + payload
  }

  @Test
  fun parsesUdpPacket() {
    val raw = ipv4Udp(query)
    val packet = UdpPacket.parse(raw, raw.size)!!
    assertEquals(40000, packet.srcPort)
    assertEquals(53, packet.dstPort)
    assertArrayEquals(bytes(10, 111, 222, 2), packet.dstAddress)
    assertArrayEquals(query, packet.payload)
  }

  @Test
  fun ignoresNonUdpAndFragments() {
    val tcp = ipv4Udp(query).also { it[9] = 6 }
    assertNull(UdpPacket.parse(tcp, tcp.size))
    val fragment = ipv4Udp(query).also { it[6] = 0x20 }
    assertNull(UdpPacket.parse(fragment, fragment.size))
    val ipv6 = ipv4Udp(query).also { it[0] = 0x60 }
    assertNull(UdpPacket.parse(ipv6, ipv6.size))
  }

  @Test
  fun buildsReplyWithSwappedEndsAndValidChecksum() {
    val raw = ipv4Udp(query)
    val packet = UdpPacket.parse(raw, raw.size)!!
    val reply = UdpPacket.buildReply(packet, bytes(1, 2, 3))
    assertEquals(31, reply.size)
    assertArrayEquals(bytes(10, 111, 222, 2), reply.copyOfRange(12, 16))
    assertArrayEquals(bytes(10, 111, 222, 1), reply.copyOfRange(16, 20))
    assertEquals(53, UdpPacket.u16(reply, 20))
    assertEquals(40000, UdpPacket.u16(reply, 22))
    // A header with a correct checksum sums to zero.
    assertEquals(0, UdpPacket.ipChecksum(reply, 0, 20))
    val parsed = UdpPacket.parse(reply, reply.size)!!
    assertArrayEquals(bytes(1, 2, 3), parsed.payload)
  }

  @Test
  fun parsesQuestionLowercased() {
    assertEquals(DnsQuestion("example.com", 1, query.size), DnsMessage.parseQuestion(query))
  }

  @Test
  fun ignoresResponsesAndTruncatedQueries() {
    val response = query.copyOf().also { it[2] = 0x81.toByte() }
    assertNull(DnsMessage.parseQuestion(response))
    assertNull(DnsMessage.parseQuestion(query.copyOf(15)))
  }

  @Test
  fun parsesAnswerWithCompressedNames() {
    val header = bytes(0x12, 0x34, 0x81, 0x80, 0, 1, 0, 3, 0, 0, 0, 0)
    val question = name("www", "example", "com") + bytes(0, 1, 0, 1)
    // CNAME www.example.com -> edge.cdn.net, then A and AAAA for it.
    val cnameData = name("edge", "cdn", "net")
    val cname =
      bytes(0xC0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, cnameData.size) + cnameData
    val cnameTarget = 12 + question.size + 12
    val a = bytes(0xC0, cnameTarget, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 93, 184, 216, 34)
    val aaaa =
      bytes(0xC0, cnameTarget, 0, 28, 0, 1, 0, 0, 0, 60, 0, 16) +
        bytes(0x26, 0x06, 0x28, 0, 0x02, 0x20, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1)
    val answer = DnsMessage.parseAnswer(header + question + cname + a + aaaa)!!
    assertEquals(0, answer.rcode)
    assertEquals(listOf("edge.cdn.net"), answer.cnames)
    assertEquals(listOf("93.184.216.34", "2606:2800:220:1:0:0:0:1"), answer.addresses)
  }

  @Test
  fun readsNxdomain() {
    val header = bytes(0x12, 0x34, 0x81, 0x83, 0, 1, 0, 0, 0, 0, 0, 0)
    val answer = DnsMessage.parseAnswer(header + name("nope", "invalid") + bytes(0, 1, 0, 1))!!
    assertEquals(3, answer.rcode)
    assertEquals(emptyList<String>(), answer.addresses)
  }

  @Test
  fun stopsOnPointerLoops() {
    val header = bytes(0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0)
    assertNull(DnsMessage.parseQuestion(header + bytes(0xC0, 12, 0, 1, 0, 1)))
  }

  @Test
  fun blockedReplyIsNxdomainForTheSameQuestion() {
    val question = DnsMessage.parseQuestion(query)!!
    val reply = DnsMessage.blockedReply(query, question, nullAddress = false)
    assertEquals(0x12, reply[0].toInt())
    assertEquals(0x34, reply[1].toInt())
    // Response, recursion desired and available, NXDOMAIN.
    assertEquals(0x81, reply[2].toInt() and 0xFF)
    assertEquals(0x83, reply[3].toInt() and 0xFF)
    val answer = DnsMessage.parseAnswer(reply)!!
    assertEquals(3, answer.rcode)
    assertEquals(emptyList<String>(), answer.addresses)
    assertArrayEquals(query.copyOfRange(12, query.size), reply.copyOfRange(12, reply.size))
  }

  @Test
  fun blockedReplyCanAnswerWithTheNullAddress() {
    val a = DnsMessage.parseQuestion(query)!!
    val replyA = DnsMessage.parseAnswer(DnsMessage.blockedReply(query, a, nullAddress = true))!!
    assertEquals(0, replyA.rcode)
    assertEquals(listOf("0.0.0.0"), replyA.addresses)

    val aaaaQuery = query.copyOf().also { it[it.size - 3] = 28 }
    val aaaa = DnsMessage.parseQuestion(aaaaQuery)!!
    assertEquals(28, aaaa.type)
    val replyAaaa = DnsMessage.parseAnswer(DnsMessage.blockedReply(aaaaQuery, aaaa, nullAddress = true))!!
    assertEquals(listOf("0:0:0:0:0:0:0:0"), replyAaaa.addresses)

    // Other types get an empty, successful answer.
    val httpsQuery = query.copyOf().also { it[it.size - 3] = 65 }
    val https = DnsMessage.parseQuestion(httpsQuery)!!
    val replyHttps = DnsMessage.parseAnswer(DnsMessage.blockedReply(httpsQuery, https, nullAddress = true))!!
    assertEquals(0, replyHttps.rcode)
    assertEquals(emptyList<String>(), replyHttps.addresses)
  }
}
