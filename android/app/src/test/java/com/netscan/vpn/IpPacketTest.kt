package com.netscan.vpn

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress

class IpPacketTest {
  private val app4 = InetAddress.getByName("10.111.222.1").address
  private val server4 = InetAddress.getByName("93.184.216.34").address
  private val app6 = InetAddress.getByName("fd00:6e73::1").address
  private val server6 = InetAddress.getByName("2606:2800:220:1::1").address

  @Test
  fun buildsTcpThatParsesBack() {
    for ((src, dst) in listOf(app4 to server4, app6 to server6)) {
      val data = "hello".toByteArray()
      val bytes = IpPacket.buildTcp(src, dst, 40000, 443, -5, 77, IpPacket.SYN or IpPacket.ACK, 1000, data, 0, 5, mss = 1400)
      val p = IpPacket.parse(bytes, bytes.size)!!
      assertEquals(IpPacket.PROTO_TCP, p.protocol)
      assertEquals(40000, p.srcPort)
      assertEquals(443, p.dstPort)
      assertEquals(-5, p.seq)
      assertEquals(77, p.ack)
      assertTrue(p.has(IpPacket.SYN) && p.has(IpPacket.ACK))
      assertEquals(1000, p.window)
      assertEquals(1400, p.mssOption())
      assertEquals("hello", String(bytes, p.payloadStart, p.payloadLength))
      // A correct checksum sums (with itself) to zero.
      val start = if (src.size == 4) 20 else 40
      assertEquals(0, IpPacket.transportChecksum(bytes, src, dst, IpPacket.PROTO_TCP, start, bytes.size - start))
      if (src.size == 4) assertEquals(0, UdpPacket.ipChecksum(bytes, 0, 20))
    }
  }

  @Test
  fun buildsUdpThatParsesBack() {
    for ((src, dst) in listOf(app4 to server4, app6 to server6)) {
      val data = ByteArray(33) { it.toByte() }
      val bytes = IpPacket.buildUdp(src, dst, 5000, 443, data, 0, data.size)
      val p = IpPacket.parse(bytes, bytes.size)!!
      assertEquals(IpPacket.PROTO_UDP, p.protocol)
      assertEquals(5000, p.srcPort)
      assertEquals(33, p.payloadLength)
      assertEquals(IpPacket.addressText(dst), IpPacket.addressText(p.dst))
      val start = if (src.size == 4) 20 else 40
      assertEquals(0, IpPacket.transportChecksum(bytes, src, dst, IpPacket.PROTO_UDP, start, bytes.size - start))
    }
  }

  @Test
  fun buildsPingRepliesWithTheAppsEchoId() {
    for ((app, server) in listOf(app4 to server4, app6 to server6)) {
      val v4 = app.size == 4
      // The app's echo request: id 0x1234, seq 7, "hello".
      val request = byteArrayOf(if (v4) 8 else -128, 0, 0, 0, 0x12, 0x34, 0, 7) + "hello".toByteArray()
      val sent = IpPacket.buildIcmp(app, server, request, 0, request.size)
      val packet = IpPacket.parse(sent, sent.size)!!
      assertTrue(packet.isEchoRequest)
      assertEquals(0x1234, packet.echoId)
      assertEquals(7, packet.echoSeq)
      // The kernel's reply carries its own id (0x0042).
      val kernel = byteArrayOf(if (v4) 0 else -127, 0, 0, 0, 0, 0x42, 0, 7) + "hello".toByteArray()
      val back = PingRelay.replyPacket(packet, kernel, kernel.size)
      val reply = IpPacket.parse(back, back.size)!!
      assertEquals(if (v4) 0 else 129, reply.icmpType)
      assertEquals(0x1234, reply.echoId)
      assertEquals(IpPacket.addressText(server), IpPacket.addressText(reply.src))
      val start = if (v4) 20 else 40
      val sum =
        if (v4) UdpPacket.ipChecksum(back, start, back.size - start)
        else IpPacket.transportChecksum(back, server, app, IpPacket.PROTO_ICMPV6, start, back.size - start)
      assertEquals(0, sum)
    }
  }

  @Test
  fun skipsWhatItCannotCarry() {
    val tcp = IpPacket.buildTcp(app4, server4, 1, 2, 0, 0, IpPacket.SYN, 0)
    assertNull(IpPacket.parse(tcp, 30)) // cut short
    val fragment = tcp.copyOf().also { it[6] = 0x20 } // more fragments
    assertNull(IpPacket.parse(fragment, fragment.size))
    val gre = tcp.copyOf().also { it[9] = 47 }
    assertNull(IpPacket.parse(gre, gre.size))
    assertNull(IpPacket.parse(ByteArray(40) { 0x50 }, 40))
    assertNull(IpPacket.buildTcp(app4, server4, 1, 2, 0, 0, IpPacket.SYN, 0).let { IpPacket.parse(it, it.size)!!.mssOption() })
  }

  @Test
  fun matchesAddressesAgainstNetworks() {
    val net = Cidr.parse("10.0.0.0/8")!!
    assertTrue(net.contains(InetAddress.getByName("10.200.1.1").address))
    assertTrue(!net.contains(InetAddress.getByName("11.0.0.1").address))
    assertTrue(!net.contains(server6))
    assertTrue(Cidr.parse("93.184.216.34")!!.contains(server4))
    assertTrue(Cidr.parse("2606:2800::/32")!!.contains(server6))
    assertTrue(Cidr.parse("10.1.2.128/25")!!.contains(InetAddress.getByName("10.1.2.200").address))
    assertTrue(!Cidr.parse("10.1.2.128/25")!!.contains(InetAddress.getByName("10.1.2.100").address))
    for (bad in listOf("example.com", "1.2.3", "300.1.1.1", "1.2.3.4/33", "*", "cafe", "1.2.3.4/x")) {
      assertNull(bad, Cidr.parse(bad))
    }
  }
}
