package com.netscan.vpn

/**
 * Finds the server name an app asks for at the start of a connection: the
 * SNI of a TLS ClientHello (sent in the clear, before encryption starts), or
 * the Host header of a plain HTTP request. Nothing is decrypted.
 */
object ServerName {
  sealed class Result {
    data class Found(val name: String) : Result()
    /** The ClientHello or request isn't all here yet. */
    object NeedMore : Result()
    /** Not TLS or HTTP, or no name in it. */
    object None : Result()
  }

  /** A ClientHello this long without a name has none (post-quantum ones run to ~2KB). */
  const val MAX_BYTES = 16 * 1024

  private val METHODS = listOf("GET ", "POST ", "HEAD ", "PUT ", "DELETE ", "OPTIONS ", "PATCH ", "CONNECT ")

  fun find(data: ByteArray, count: Int): Result {
    if (count <= 0) return Result.NeedMore
    if (data[0].toInt() == 0x16) return tls(data, count)
    return http(data, count)
  }

  private fun tls(data: ByteArray, count: Int): Result {
    // The handshake can span several TLS records: join their bodies.
    val handshake = java.io.ByteArrayOutputStream()
    var i = 0
    var needed = -1
    while (true) {
      if (needed >= 0 && handshake.size() >= needed) break
      if (i + 5 > count) return more(count)
      if (data[i].toInt() != 0x16 || data[i + 1].toInt() != 3) return Result.None
      val recordLength = IpPacket.u16(data, i + 3)
      if (i + 5 + recordLength > count) {
        // Read what's here: the name is often in the first part.
        handshake.write(data, i + 5, count - i - 5)
        return clientHello(handshake.toByteArray(), partial = true) ?: more(count)
      }
      handshake.write(data, i + 5, recordLength)
      i += 5 + recordLength
      val bytes = handshake.toByteArray()
      if (needed < 0 && bytes.size >= 4) {
        if (bytes[0].toInt() != 1) return Result.None // not a ClientHello
        needed = 4 + ((bytes[1].toInt() and 0xFF) shl 16) + IpPacket.u16(bytes, 2)
      }
    }
    return clientHello(handshake.toByteArray(), partial = false) ?: Result.None
  }

  private fun more(count: Int) = if (count >= MAX_BYTES) Result.None else Result.NeedMore

  /** Null when the name isn't in [hello] (or, if [partial], not yet). */
  private fun clientHello(hello: ByteArray, partial: Boolean): Result? {
    try {
      if (hello.size < 4 || hello[0].toInt() != 1) return if (partial) null else Result.None
      var p = 4 + 2 + 32 // type and length, version, random
      p += 1 + (hello[p].toInt() and 0xFF) // session id
      p += 2 + IpPacket.u16(hello, p) // cipher suites
      p += 1 + (hello[p].toInt() and 0xFF) // compression
      val end = minOf(hello.size, p + 2 + IpPacket.u16(hello, p))
      p += 2
      while (p + 4 <= end) {
        val type = IpPacket.u16(hello, p)
        val size = IpPacket.u16(hello, p + 2)
        p += 4
        if (type == 0) {
          if (p + size > hello.size) return null
          // server_name_list: length, then entries of type, length, name.
          var q = p + 2
          while (q + 3 <= p + size) {
            val nameType = hello[q].toInt()
            val nameLength = IpPacket.u16(hello, q + 1)
            if (nameType == 0 && q + 3 + nameLength <= p + size) {
              val name = String(hello, q + 3, nameLength, Charsets.US_ASCII).lowercase().trimEnd('.')
              return if (valid(name)) Result.Found(name) else Result.None
            }
            q += 3 + nameLength
          }
          return Result.None
        }
        p += size
      }
    } catch (_: IndexOutOfBoundsException) {
      return if (partial) null else Result.None
    }
    return if (partial) null else Result.None
  }

  private fun http(data: ByteArray, count: Int): Result {
    val start = String(data, 0, minOf(count, 8), Charsets.US_ASCII)
    // "GE" could still be a GET: wait for more.
    if (METHODS.none { it.startsWith(start) || start.startsWith(it) }) return Result.None
    if (METHODS.none { start.startsWith(it) }) return more(count)
    val text = String(data, 0, minOf(count, MAX_BYTES), Charsets.ISO_8859_1)
    val headersEnd = text.indexOf("\r\n\r\n")
    val headers = if (headersEnd >= 0) text.substring(0, headersEnd) else text
    for (line in headers.split("\r\n").drop(1)) {
      if (line.length > 5 && line.regionMatches(0, "host:", 0, 5, ignoreCase = true)) {
        val host = line.substring(5).trim().lowercase().substringBefore(':').trimEnd('.')
        return if (valid(host)) Result.Found(host) else Result.None
      }
    }
    return if (headersEnd >= 0) Result.None else more(count)
  }

  private fun valid(name: String) =
    name.isNotEmpty() && name.length <= 253 && name.all { it.isLetterOrDigit() || it == '.' || it == '-' || it == '_' }
}
