package com.netscan.vpn

import org.junit.Assert.assertEquals
import org.junit.Test

class ServerNameTest {
  private fun find(bytes: ByteArray, count: Int = bytes.size) = ServerName.find(bytes, count)

  @Test
  fun readsTheSniOfAClientHello() {
    val hello = TlsHello.build("API.Example.com")
    assertEquals(ServerName.Result.Found("api.example.com"), find(hello))
  }

  @Test
  fun waitsForAClientHelloSplitAcrossPackets() {
    // A big (post-quantum) hello, its name after the padding.
    val hello = TlsHello.build("late.example.com", padding = 1800)
    assertEquals(ServerName.Result.NeedMore, find(hello, 1000))
    assertEquals(ServerName.Result.Found("late.example.com"), find(hello))
  }

  @Test
  fun joinsAHelloSplitAcrossRecords() {
    val hello = TlsHello.build("records.example.com", padding = 300, recordSize = 100)
    assertEquals(ServerName.Result.Found("records.example.com"), find(hello))
  }

  @Test
  fun aHelloWithoutANameHasNone() {
    assertEquals(ServerName.Result.None, find(TlsHello.build(null)))
  }

  @Test
  fun readsTheHostOfAnHttpRequest() {
    val request = "GET /x HTTP/1.1\r\nUser-Agent: t\r\nHost: Plain.Example.com:8080\r\n\r\n".toByteArray()
    assertEquals(ServerName.Result.Found("plain.example.com"), find(request))
    assertEquals(ServerName.Result.NeedMore, find(request, 2))
    assertEquals(ServerName.Result.NeedMore, find(request, 20))
    assertEquals(ServerName.Result.None, find("GET / HTTP/1.0\r\n\r\n".toByteArray()))
  }

  @Test
  fun otherProtocolsHaveNone() {
    assertEquals(ServerName.Result.None, find("SSH-2.0-OpenSSH_9\r\n".toByteArray()))
    assertEquals(ServerName.Result.None, find(byteArrayOf(0x16, 0x02, 0, 0, 0)))
    assertEquals(ServerName.Result.NeedMore, find(ByteArray(0)))
  }
}
