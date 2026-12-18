package com.netscan.vpn

import java.net.InetAddress

/** An address ("1.2.3.4") or network ("10.0.0.0/8", "2001:db8::/32"). */
class Cidr(val address: ByteArray, val prefix: Int) {
  fun contains(other: ByteArray): Boolean {
    if (other.size != address.size) return false
    val whole = prefix / 8
    for (i in 0 until whole) if (other[i] != address[i]) return false
    val rest = prefix % 8
    if (rest == 0) return true
    val mask = (0xFF shl (8 - rest)) and 0xFF
    return (other[whole].toInt() and mask) == (address[whole].toInt() and mask)
  }

  companion object {
    private val V4 = Regex("""^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$""")
    private val V6 = Regex("""^[0-9a-f:.]+$""")

    /** Null if [text] is not an address or network (a domain, say). */
    fun parse(text: String): Cidr? {
      val slash = text.indexOf('/')
      val host = (if (slash < 0) text else text.substring(0, slash)).lowercase()
      val bytes = v4(host) ?: v6(host) ?: return null
      val max = bytes.size * 8
      val prefix = if (slash < 0) max else text.substring(slash + 1).toIntOrNull() ?: return null
      if (prefix !in 0..max) return null
      return Cidr(bytes, prefix)
    }

    private fun v4(text: String): ByteArray? {
      val m = V4.matchEntire(text) ?: return null
      val parts = m.groupValues.drop(1).map { it.toInt() }
      if (parts.any { it > 255 }) return null
      return ByteArray(4) { parts[it].toByte() }
    }

    private fun v6(text: String): ByteArray? {
      // A name can't contain ':', so this never makes a DNS lookup.
      if (!text.contains(':') || !V6.matches(text)) return null
      return try {
        val bytes = InetAddress.getByName(text).address
        if (bytes.size == 16) bytes else null
      } catch (_: Exception) {
        null
      }
    }
  }
}
