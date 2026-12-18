package com.netscan.vpn

import java.io.ByteArrayOutputStream

/** Builds TLS ClientHello records for tests. */
object TlsHello {
  fun build(name: String?, padding: Int = 0, recordSize: Int = 16_384): ByteArray {
    val ext = ByteArrayOutputStream()
    // A different extension first, so the parser has to skip one.
    ext.u16(0x000a); ext.u16(4); ext.u16(2); ext.u16(0x001d)
    if (padding > 0) {
      ext.u16(0x0015); ext.u16(padding); ext.write(ByteArray(padding))
    }
    if (name != null) {
      val n = name.toByteArray()
      ext.u16(0); ext.u16(n.size + 5); ext.u16(n.size + 3); ext.write(0); ext.u16(n.size); ext.write(n)
    }
    val body = ByteArrayOutputStream()
    body.u16(0x0303)
    body.write(ByteArray(32))
    body.write(0) // session id
    body.u16(2); body.u16(0x1301)
    body.write(1); body.write(0)
    val e = ext.toByteArray()
    body.u16(e.size); body.write(e)
    val b = body.toByteArray()
    val handshake = ByteArrayOutputStream()
    handshake.write(1)
    handshake.write(b.size ushr 16); handshake.u16(b.size and 0xFFFF)
    handshake.write(b)
    val h = handshake.toByteArray()
    // Split into records of at most recordSize.
    val out = ByteArrayOutputStream()
    var i = 0
    while (i < h.size) {
      val n = minOf(recordSize, h.size - i)
      out.write(0x16); out.u16(0x0301); out.u16(n); out.write(h, i, n)
      i += n
    }
    return out.toByteArray()
  }

  private fun ByteArrayOutputStream.u16(v: Int) {
    write(v ushr 8); write(v and 0xFF)
  }
}
