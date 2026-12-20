package com.netscan.vpn

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Plays an app on the other side of the VPN interface: hand-made packets go
 * into the forwarder, which must carry them to a real server on this machine
 * and bring the answers back as packets.
 */
class ForwarderTest {
  private val toApp = LinkedBlockingQueue<IpPacket>()
  private val app = InetAddress.getByName("10.111.222.1").address
  private val local = InetAddress.getByName("127.0.0.1").address
  private lateinit var forwarder: Forwarder

  private val host =
    object : Forwarder.Host {
      override fun protect(socket: Socket) = true
      override fun protect(socket: DatagramSocket) = true
      override fun protect(fd: java.io.FileDescriptor) = true
      override fun ownerUid(protocol: Int, src: InetSocketAddress, dst: InetSocketAddress) = 10123
      override fun packagesOf(uid: Int) = listOf("com.example.app")
      override fun write(packet: ByteArray) {
        toApp.add(IpPacket.parse(packet, packet.size)!!)
      }
      override fun redirect(address: InetAddress, port: Int) = InetSocketAddress(address, port)
    }

  @Before
  fun setUp() {
    BlockStore.apply(JSONObject().put("enabled", false).toString())
    forwarder = Forwarder(host)
  }

  @After
  fun tearDown() {
    forwarder.stop()
    BlockStore.apply(JSONObject().put("enabled", false).toString())
  }

  private fun next(): IpPacket = toApp.poll(5, TimeUnit.SECONDS) ?: throw AssertionError("nothing came back")

  private fun send(port: Int, appPort: Int, seq: Int, ack: Int, flags: Int, data: ByteArray = ByteArray(0)) =
    forwarder.submit(IpPacket.buildTcp(app, local, appPort, port, seq, ack, flags, 65535, data, 0, data.size, mss = if (flags == IpPacket.SYN) 1400 else null))

  private fun lastFlow(): JSONObject {
    val flows = JSONObject(ConnectionLog.since(0, 10_000)).getJSONArray("flows")
    return flows.getJSONObject(flows.length() - 1)
  }

  @Test
  fun carriesATcpConnectionBothWays() {
    val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    val got = LinkedBlockingQueue<String>()
    thread {
      server.accept().use { s ->
        val line = s.getInputStream().bufferedReader().readLine()
        got.add(line)
        // More than one segment back, to exercise the window.
        s.getOutputStream().write((line.uppercase() + "\n").repeat(1000).toByteArray())
      }
    }
    val port = server.localPort
    send(port, 40001, 1000, 0, IpPacket.SYN)
    val synAck = next()
    assertTrue(synAck.has(IpPacket.SYN) && synAck.has(IpPacket.ACK))
    assertEquals(1001, synAck.ack)
    val theirs = synAck.seq + 1

    send(port, 40001, 1001, theirs, IpPacket.ACK or IpPacket.PSH, "hello\n".toByteArray())
    assertEquals("hello", got.poll(5, TimeUnit.SECONDS))

    // Read everything, acknowledging as an app would, until the server's FIN.
    val received = StringBuilder()
    var expected = theirs
    var finished = false
    while (!finished) {
      val p = next()
      if (p.payloadLength > 0 && p.seq == expected) {
        received.append(String(p.buffer, p.payloadStart, p.payloadLength))
        expected += p.payloadLength
      }
      if (p.has(IpPacket.FIN) && p.seq == expected) {
        expected += 1
        finished = true
      }
      send(port, 40001, 1007, expected, IpPacket.ACK)
    }
    assertEquals("HELLO\n".repeat(1000), received.toString())
    send(port, 40001, 1007, expected, IpPacket.FIN or IpPacket.ACK)
    val lastAck = generateSequence { toApp.poll(5, TimeUnit.SECONDS) }.first { it.ack == 1008 }
    assertNotNull(lastAck)

    Thread.sleep(300)
    val flow = lastFlow()
    assertEquals("tcp", flow.getString("protocol"))
    assertEquals("127.0.0.1", flow.getString("ip"))
    assertEquals(port, flow.getInt("port"))
    assertEquals(10123, flow.getInt("uid"))
    assertEquals(6, flow.getLong("bytesOut"))
    assertEquals(6000, flow.getLong("bytesIn"))
    assertTrue("closed", !flow.isNull("end"))
    server.close()
  }

  @Test
  fun readsTheServerNameAndBlocksByIt() {
    BlockStore.apply(
      JSONObject("""{"enabled":true,"rules":[{"pattern":"blocked.example","subdomains":true,"allow":false,"uid":null,"except":[],"priority":2020,"reason":"Your rule"}]}""").toString(),
    )
    val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    val bytesSeen = LinkedBlockingQueue<Int>()
    thread {
      server.accept().use { s -> bytesSeen.add(s.getInputStream().read()) }
    }
    val port = server.localPort
    send(port, 40002, 5000, 0, IpPacket.SYN)
    val synAck = next()
    send(port, 40002, 5001, synAck.seq + 1, IpPacket.ACK or IpPacket.PSH, TlsHello.build("www.blocked.example"))
    val reset = generateSequence { toApp.poll(5, TimeUnit.SECONDS) }.first { it.has(IpPacket.RST) }
    assertNotNull(reset)
    // The server never got the ClientHello.
    assertEquals(-1, bytesSeen.poll(5, TimeUnit.SECONDS))
    Thread.sleep(200)
    val flow = lastFlow()
    assertEquals("www.blocked.example", flow.getString("sni"))
    assertEquals("Your rule", flow.getString("blocked"))
    server.close()
  }

  @Test
  fun refusesBlockedAddressesAtOnce() {
    BlockStore.apply(
      JSONObject("""{"enabled":true,"rules":[{"pattern":"127.0.0.0/8","subdomains":false,"allow":false,"uid":null,"except":[],"priority":2009,"reason":"Your rule: block 127.0.0.0/8"}]}""").toString(),
    )
    send(9, 40003, 7000, 0, IpPacket.SYN)
    val reset = next()
    assertTrue(reset.has(IpPacket.RST))
    assertEquals(7001, reset.ack)
    assertEquals("Your rule: block 127.0.0.0/8", lastFlow().getString("blocked"))
  }

  @Test
  fun cutsOpenConnectionsANewRuleBlocks() {
    val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
    thread {
      // Keeps the connection open until NetScan closes it.
      try {
        server.accept().use { s -> while (s.getInputStream().read() >= 0) {} }
      } catch (_: Exception) {}
    }
    val port = server.localPort
    send(port, 40004, 9000, 0, IpPacket.SYN)
    val synAck = next()
    send(port, 40004, 9001, synAck.seq + 1, IpPacket.ACK or IpPacket.PSH, TlsHello.build("later.example"))
    Thread.sleep(300)
    assertTrue("still open", lastFlow().isNull("end"))
    toApp.clear()

    BlockStore.apply(
      JSONObject("""{"enabled":true,"rules":[{"pattern":"later.example","subdomains":true,"allow":false,"uid":null,"except":[],"priority":2020,"reason":"Your rule: block later.example"}]}""").toString(),
    )
    val reset = generateSequence { toApp.poll(5, TimeUnit.SECONDS) }.first { it.has(IpPacket.RST) }
    assertEquals(40004, reset.dstPort)
    Thread.sleep(100)
    val flow = lastFlow()
    assertEquals("Your rule: block later.example", flow.getString("blocked"))
    assertTrue("closed", !flow.isNull("end"))
    server.close()
  }

  @Test
  fun refusesQuicToAnAddressLookedUpForABlockedName() {
    BlockStore.apply(
      JSONObject("""{"enabled":true,"rules":[{"pattern":"quic.example","subdomains":true,"allow":false,"uid":null,"except":[],"priority":2020,"reason":"Your rule: block quic.example"}]}""").toString(),
    )
    // The app looked the name up before the rule (its answer is cached).
    HostNames.recordLookup(10123, "www.quic.example", listOf("127.0.0.1"))
    val data = "quic initial".toByteArray()
    forwarder.submit(IpPacket.buildUdp(app, local, 50001, 443, data, 0, data.size))
    Thread.sleep(300)
    val flow = lastFlow()
    assertEquals(443, flow.getInt("port"))
    assertEquals("www.quic.example", flow.getString("lookup"))
    assertEquals("Your rule: block quic.example", flow.getString("blocked"))
    // Plain UDP to the same address on another port is still only a hint.
    forwarder.submit(IpPacket.buildUdp(app, local, 50002, 9, data, 0, data.size))
    Thread.sleep(300)
    assertTrue(lastFlow().isNull("blocked"))
  }

  @Test
  fun relaysUdp() {
    val server = DatagramSocket(0, InetAddress.getByName("127.0.0.1"))
    thread {
      val buffer = ByteArray(100)
      val p = DatagramPacket(buffer, buffer.size)
      server.receive(p)
      server.send(DatagramPacket(buffer, p.length, p.socketAddress))
    }
    val data = "ping".toByteArray()
    forwarder.submit(IpPacket.buildUdp(app, local, 50000, server.localPort, data, 0, data.size))
    val reply = next()
    assertEquals(IpPacket.PROTO_UDP, reply.protocol)
    assertEquals(50000, reply.dstPort)
    assertEquals("ping", String(reply.buffer, reply.payloadStart, reply.payloadLength))
    Thread.sleep(100)
    val flow = lastFlow()
    assertEquals("udp", flow.getString("protocol"))
    assertEquals(4, flow.getLong("bytesIn"))
    server.close()
  }

  @Test
  fun resetsConnectionsItDoesNotKnow() {
    send(9, 40004, 100, 555, IpPacket.ACK, "x".toByteArray())
    val reset = next()
    assertTrue(reset.has(IpPacket.RST))
    assertEquals(555, reset.seq)
  }
}
